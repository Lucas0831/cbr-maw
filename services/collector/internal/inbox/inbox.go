// Package inbox 实现投喂箱清洗（inbox.ingest）。
//
// 对齐参考实现 commorcial/src/cbr/ingest/inbox.py 的口径：
//   - 支持 CSV / TSV / TXT / JSON / JSONL / XLSX / ZIP（zip 内递归识别）
//   - 编码探测、表头提升、脏行剔除、千分位/货币符、占位符、紧凑日期、Excel 序列号
//   - 长表 / 宽表 / 语料三形态自动识别
//   - 列名 → 序列自动映射（海外因子优先、长关键词优先、未命中 custom.*）
//   - 逐文件结论：accepted（含 series_id / rows / release_time_rule / evidence）
//     与 rejected（原因 + rejected/<file>.error.txt），脏文件不阻断其它文件
//   - 产出规范化 NDJSON 中间文件，交给 kernel 的 pit.ingest 落库（Go 不写 DuckDB）
package inbox

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"cbr-maw/services/collector/internal/evidence"
	"cbr-maw/services/collector/internal/series"
)

// SupportedExt 是支持的文件扩展名。
var SupportedExt = map[string]bool{
	".csv": true, ".tsv": true, ".txt": true,
	".xlsx": true,
	".json": true, ".jsonl": true, ".ndjson": true,
	".zip": true,
}

var skipFiles = map[string]bool{"readme.txt": true, ".ds_store": true, "thumbs.db": true}

// Table 是从一个文件/工作表解析出的二维表（已提升表头、清理列名）。
type Table struct {
	Hint   string // 用于 custom.* 命名与映射兜底的文件名提示
	Header []string
	Rows   [][]string
}

// Options 是清洗参数。
type Options struct {
	DeclaredSource  string
	AsOf            string
	Overrides       map[string]string // 列名 → 序列 ID 覆盖
	IntermediateDir string            // NDJSON 产出目录
	RejectedDir     string            // 拒绝文件目录
	Now             time.Time
}

// Accepted 是一个被接受的文件结论。
type Accepted struct {
	File            string                 `json:"file"`
	SeriesID        string                 `json:"series_id"`
	Rows            int                    `json:"rows"`
	ReleaseTimeRule string                 `json:"release_time_rule"`
	Evidence        *evidence.FileEvidence `json:"evidence"`
	// MappingBasis 说明该 series_id 是精确命中 / 列名命中 / 文件名命中 / 自定义。
	MappingBasis string `json:"mapping_basis,omitempty"`
	// IntermediatePath 是本次产出的规范化 NDJSON 中间文件路径。
	// 必须对外暴露：调用方（TS 编排层）需据此调用 kernel 的 pit.ingest 落库，
	// 否则 inbox.ingest 只写文件不入库，上传的数据永远不会进入工作区。
	IntermediatePath string `json:"intermediate_path,omitempty"`

	writtenPath string
}

// Rejected 是一个被拒绝的文件结论。
type Rejected struct {
	File      string  `json:"file"`
	Reason    string  `json:"reason"`
	ErrorFile *string `json:"error_file"`
}

// Result 是 inbox.ingest 的响应体。
type Result struct {
	BatchID  string     `json:"batch_id"`
	Accepted []Accepted `json:"accepted"`
	Rejected []Rejected `json:"rejected"`
}

// Extend evidence package with the file-level shape used by the contract.
// (Declared here to keep the response type local to the inbox domain.)

// MappingRules 返回可查的列名映射规则表（设置页展示 / 覆盖依据）。
func MappingRules() []series.MappingRule { return series.MappingRules() }

// Ingest 处理一个投递文件或压缩包，返回逐文件结论。
//
// 单个成员文件失败只记入 rejected，不中断其它成员。
func Ingest(path string, opts Options) (*Result, error) {
	info, err := os.Stat(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, &MissingError{Path: path}
		}
		return nil, err
	}
	if info.IsDir() {
		return nil, fmt.Errorf("path 必须是文件，不能是目录：%s", path)
	}
	if opts.Now.IsZero() {
		opts.Now = time.Now()
	}
	result := &Result{
		BatchID:  "batch_" + opts.Now.Format("20060102_150405"),
		Accepted: []Accepted{},
		Rejected: []Rejected{},
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("读取投递文件失败: %w", err)
	}
	if err := ensureDirs(opts); err != nil {
		return nil, err
	}
	members, err := expand(path, data)
	if err != nil {
		result.Rejected = append(result.Rejected, reject(opts, path, err))
		return result, nil
	}
	for _, m := range members {
		accepted := processMember(m, opts, result.BatchID)
		if accepted == nil {
			continue
		}
		if accepted.err != nil {
			result.Rejected = append(result.Rejected, reject(opts, m.name, accepted.err))
			continue
		}
		result.Accepted = append(result.Accepted, accepted.items...)
	}
	return result, nil
}

// MissingError 表示投递文件不存在（映射为 E_DATA_MISSING）。
type MissingError struct{ Path string }

func (e *MissingError) Error() string { return "文件不存在：" + e.Path }

func ensureDirs(opts Options) error {
	for _, dir := range []string{opts.IntermediateDir, opts.RejectedDir} {
		if dir == "" {
			continue
		}
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("创建目录 %s 失败: %w", dir, err)
		}
	}
	return nil
}

// member 是压缩包内（或单文件）的一个待处理成员。
type member struct {
	name string // 展示用文件名（zip 内为相对路径）
	data []byte
}

func expand(path string, data []byte) ([]member, error) {
	ext := strings.ToLower(filepath.Ext(path))
	if ext != ".zip" {
		if !SupportedExt[ext] {
			return nil, fmt.Errorf("不支持的文件类型：%s", ext)
		}
		return []member{{name: filepath.Base(path), data: data}}, nil
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, fmt.Errorf("ZIP 解析失败: %w", err)
	}
	names := make([]string, 0, len(zr.File))
	byName := map[string]*zip.File{}
	for _, f := range zr.File {
		name := f.Name
		if strings.HasSuffix(name, "/") || strings.Contains(name, "__MACOSX") ||
			strings.HasPrefix(filepath.Base(name), "~$") || skipFiles[strings.ToLower(filepath.Base(name))] {
			continue
		}
		if filepath.Ext(name) == "" || !SupportedExt[strings.ToLower(filepath.Ext(name))] {
			continue
		}
		if strings.ToLower(filepath.Ext(name)) == ".zip" {
			continue
		}
		names = append(names, name)
		byName[name] = f
	}
	if len(names) == 0 {
		return nil, errors.New("ZIP 压缩包中未发现可识别的数据文件")
	}
	sort.Strings(names)
	out := make([]member, 0, len(names))
	const maxMemberBytes = 256 << 20 // 单个成员解压上限，防止压缩炸弹撑爆内存
	for _, name := range names {
		rc, err := byName[name].Open()
		if err != nil {
			return nil, fmt.Errorf("读取压缩包成员 %s 失败: %w", name, err)
		}
		content, err := io.ReadAll(io.LimitReader(rc, maxMemberBytes+1))
		rc.Close()
		if err != nil {
			return nil, fmt.Errorf("读取压缩包成员 %s 失败: %w", name, err)
		}
		if len(content) > maxMemberBytes {
			return nil, fmt.Errorf("压缩包成员 %s 解压后超过 256MB 上限", name)
		}
		out = append(out, member{name: name, data: content})
	}
	return out, nil
}

type memberOutcome struct {
	items []Accepted
	err   error
}

func processMember(m member, opts Options, batchID string) *memberOutcome {
	tables, err := LoadTables(m.name, m.data)
	if err != nil {
		return &memberOutcome{err: err}
	}
	var items []Accepted
	hadContent := false
	for _, table := range tables {
		if len(table.Rows) == 0 {
			continue
		}
		hadContent = true
		if docs := extractDocuments(table); len(docs) > 0 {
			item, err := writeDocuments(m.name, table.Hint, docs, m.data, opts, batchID)
			if err != nil {
				return &memberOutcome{err: err}
			}
			items = append(items, item)
			continue
		}
		obs, err := extractObservations(table, opts.Overrides)
		if err != nil {
			return &memberOutcome{err: err}
		}
		if len(obs.groups) == 0 {
			continue
		}
		for _, group := range obs.groups {
			dropped := obs.dropped
			if group.Dropped > 0 {
				dropped = group.Dropped
			}
			item, err := writeObservations(m.name, table.Hint, group, dropped, m.data, opts, batchID)
			if err != nil {
				return &memberOutcome{err: err}
			}
			items = append(items, item)
		}
	}
	if !hadContent {
		return &memberOutcome{err: errors.New("文件为空或无有效数据行")}
	}
	if len(items) == 0 {
		return &memberOutcome{err: errors.New("未能识别出有效日期/数值序列或标题/正文文档列")}
	}
	return &memberOutcome{items: items}
}

func reject(opts Options, name string, cause error) Rejected {
	base := filepath.Base(name)
	out := Rejected{File: base, Reason: shortReason(cause)}
	if opts.RejectedDir != "" {
		path := filepath.Join(opts.RejectedDir, base+".error.txt")
		_ = os.WriteFile(path, []byte(cause.Error()), 0o644)
		out.ErrorFile = &path
	}
	return out
}

func shortReason(err error) string {
	msg := err.Error()
	switch {
	case strings.Contains(msg, "不支持的文件类型"):
		return "不支持的文件类型"
	case strings.Contains(msg, "未能识别"):
		return "表头无法识别为任何规范序列"
	case strings.Contains(msg, "ZIP"):
		return "压缩包解析失败"
	case strings.Contains(msg, "空"):
		return "文件为空或无有效数据行"
	default:
		return msg
	}
}

// LoadTables 按扩展名读取一个或多个表（xlsx 多工作表各自成表）。
