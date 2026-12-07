package inbox

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"github.com/xuri/excelize/v2"

	"cbr-maw/services/collector/internal/clean"
)

func LoadTables(name string, data []byte) ([]Table, error) {
	ext := strings.ToLower(filepath.Ext(name))
	stem := strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))
	switch ext {
	case ".csv", ".tsv", ".txt":
		table, err := loadDelimited(stem, data, ext)
		if err != nil {
			return nil, err
		}
		return []Table{table}, nil
	case ".xlsx":
		return loadXLSX(stem, data)
	case ".json", ".jsonl", ".ndjson":
		table, err := loadJSON(stem, data, ext)
		if err != nil {
			return nil, err
		}
		return []Table{table}, nil
	default:
		return nil, fmt.Errorf("不支持的文件类型：%s", ext)
	}
}

func loadDelimited(stem string, data []byte, ext string) (Table, error) {
	text, err := clean.DecodeText(data)
	if err != nil {
		return Table{}, err
	}
	sep := ','
	if ext == ".tsv" {
		sep = '\t'
	} else if !strings.Contains(text, ",") && strings.Contains(text, "\t") {
		sep = '\t'
	}
	reader := csv.NewReader(strings.NewReader(text))
	reader.Comma = sep
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true
	records, err := reader.ReadAll()
	if err != nil {
		return Table{}, fmt.Errorf("文本表格解析失败: %w", err)
	}
	return buildTable(stem, records), nil
}

func loadXLSX(stem string, data []byte) ([]Table, error) {
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("Excel 解析失败: %w", err)
	}
	defer f.Close()
	sheets := f.GetSheetList()
	out := []Table{}
	for _, sheet := range sheets {
		rows, err := f.GetRows(sheet)
		if err != nil {
			continue
		}
		hint := stem
		if len(sheets) > 1 {
			hint = stem + "_" + sheet
		}
		table := buildTable(hint, rows)
		if len(table.Rows) > 0 {
			out = append(out, table)
		}
	}
	if len(out) == 0 {
		return nil, errors.New("Excel 无有效工作表或全部为空")
	}
	return out, nil
}

func loadJSON(stem string, data []byte, ext string) (Table, error) {
	text, err := clean.DecodeText(data)
	if err != nil {
		return Table{}, err
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return Table{}, errors.New("JSON 内容为空")
	}
	var records []map[string]any
	if ext == ".jsonl" || ext == ".ndjson" {
		for _, line := range strings.Split(text, "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			var rec map[string]any
			if err := json.Unmarshal([]byte(line), &rec); err != nil {
				return Table{}, fmt.Errorf("JSONL 行解析失败: %w", err)
			}
			records = append(records, rec)
		}
	} else {
		var payload any
		if err := json.Unmarshal([]byte(text), &payload); err != nil {
			return Table{}, fmt.Errorf("JSON 解析失败: %w", err)
		}
		records = jsonRecords(payload)
	}
	if len(records) == 0 {
		return Table{}, errors.New("JSON 顶层结构需为对象或记录列表")
	}
	header := orderedKeys(records)
	rows := make([][]string, 0, len(records))
	for _, rec := range records {
		row := make([]string, len(header))
		for i, key := range header {
			row[i] = jsonScalar(rec[key])
		}
		rows = append(rows, row)
	}
	return buildTable(stem, append([][]string{header}, rows...)), nil
}

func jsonRecords(payload any) []map[string]any {
	switch v := payload.(type) {
	case []any:
		out := make([]map[string]any, 0, len(v))
		for _, item := range v {
			if rec, ok := item.(map[string]any); ok {
				out = append(out, rec)
			}
		}
		return out
	case map[string]any:
		for _, key := range []string{"data", "records", "rows", "items", "documents", "series"} {
			if list, ok := v[key].([]any); ok {
				return jsonRecords(list)
			}
		}
		return []map[string]any{v}
	default:
		return nil
	}
}

func orderedKeys(records []map[string]any) []string {
	seen := map[string]bool{}
	var keys []string
	for _, rec := range records {
		for k := range rec {
			if !seen[k] {
				seen[k] = true
				keys = append(keys, k)
			}
		}
	}
	sort.Strings(keys)
	return keys
}

func jsonScalar(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return t
	case float64:
		return strconvF(t)
	case bool:
		if t {
			return "true"
		}
		return "false"
	default:
		return fmt.Sprint(t)
	}
}

func strconvF(f float64) string {
	return strings.TrimSuffix(strings.TrimRight(fmt.Sprintf("%.10f", f), "0"), ".")
}

// buildTable 做表头提升、列名清理、空行/尾部说明行剔除。
func buildTable(hint string, raw [][]string) Table {
	raw = trimEmpty(raw)
	if len(raw) == 0 {
		return Table{Hint: hint}
	}
	raw = promoteHeader(raw)
	header := make([]string, len(raw[0]))
	seen := map[string]int{}
	for i, col := range raw[0] {
		name := strings.TrimSpace(strings.TrimPrefix(col, "\ufeff"))
		name = strings.NewReplacer("\r", " ", "\n", " ").Replace(name)
		if name == "" || strings.HasPrefix(strings.ToLower(name), "unnamed:") || strings.EqualFold(name, "nan") {
			name = fmt.Sprintf("col_%d", i)
		}
		if n, ok := seen[name]; ok {
			seen[name] = n + 1
			name = fmt.Sprintf("%s_%d", name, n)
		} else {
			seen[name] = 1
		}
		header[i] = name
	}
	rows := make([][]string, 0, len(raw)-1)
	for _, row := range raw[1:] {
		row = fitRow(row, len(header))
		if isBlank(row) {
			continue
		}
		if len(row) > 0 && clean.IsFooter(row[0]) {
			continue
		}
		rows = append(rows, row)
	}
	return Table{Hint: hint, Header: header, Rows: rows}
}

func promoteHeader(raw [][]string) [][]string {
	if len(raw) < 2 {
		return raw
	}
	unnamed := 0
	for _, col := range raw[0] {
		lower := strings.ToLower(strings.TrimSpace(col))
		if lower == "" || strings.HasPrefix(lower, "unnamed:") {
			unnamed++
		}
	}
	if float64(unnamed)/float64(max(len(raw[0]), 1)) < 0.5 {
		return raw
	}
	limit := min(5, len(raw)-1)
	for i := 0; i < limit; i++ {
		cells := raw[i]
		nonEmpty := 0
		hasHeaderWord := false
		for _, c := range cells {
			t := strings.ToLower(strings.TrimSpace(c))
			if t == "" || t == "nan" {
				continue
			}
			nonEmpty++
			if isHeaderWord(t) {
				hasHeaderWord = true
			}
		}
		if nonEmpty >= 2 && hasHeaderWord {
			promoted := make([][]string, 0, len(raw)-i-1)
			header := make([]string, len(cells))
			for j, c := range cells {
				t := strings.TrimSpace(c)
				if t == "" || strings.EqualFold(t, "nan") {
					t = fmt.Sprintf("col_%d", j)
				}
				header[j] = t
			}
			promoted = append(promoted, header)
			promoted = append(promoted, raw[i+1:]...)
			return promoted
		}
	}
	return raw
}

func isHeaderWord(s string) bool {
	for _, w := range []string{"date", "日期", "时间", "time", "series", "指标", "value", "数值", "title", "标题", "body", "正文", "source", "来源", "代码", "code"} {
		if strings.Contains(s, w) {
			return true
		}
	}
	return false
}

func trimEmpty(raw [][]string) [][]string {
	for len(raw) > 0 && isBlank(raw[0]) {
		raw = raw[1:]
	}
	for len(raw) > 0 && isBlank(raw[len(raw)-1]) {
		raw = raw[:len(raw)-1]
	}
	return raw
}

func isBlank(row []string) bool {
	for _, c := range row {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

// fitRow 把行对齐到表头宽度：缺列补空，多出的单元格丢弃。
//
// 多出单元格几乎总是未加引号的千分位/分隔符造成的列错位（如 ¥4,010）；
// 表头已定义列数，多出的数据不属于任何列，保留只会污染出假的 custom 序列。
func fitRow(row []string, n int) []string {
	if len(row) == n {
		return row
	}
	out := make([]string, n)
	copy(out, row)
	return out
}

// observationGroup 是一个序列的清洗结果。
