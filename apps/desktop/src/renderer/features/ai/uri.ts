import {
  BookOpen,
  Database,
  FileText,
  FolderOpen,
  Globe,
  Layers,
  LayoutDashboard,
  LineChart,
  Route,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type React from 'react';

/** 资源句柄的解析与人话化；UI 与详情侧栏共用，避免各写一套。 */

export type UriScheme =
  | 'series'
  | 'ev'
  | 'kb'
  | 'mem'
  | 'ws'
  | 'web'
  | 'view'
  | 'run'
  | 'bb'
  | 'wiki'
  | 'brainstorm';

export const SCHEME_META: Record<
  UriScheme,
  { label: string; icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }
> = {
  series: { label: '数据序列', icon: LineChart },
  ev: { label: '证据', icon: ShieldCheck },
  kb: { label: '知识片段', icon: FileText },
  mem: { label: '记忆', icon: Database },
  ws: { label: '工作区', icon: FolderOpen },
  web: { label: '网页快照', icon: Globe },
  view: { label: '页面上下文', icon: LayoutDashboard },
  run: { label: '研判记录', icon: Route },
  bb: { label: '共享白板条目', icon: Layers },
  wiki: { label: '专题条目', icon: BookOpen },
  brainstorm: { label: '群聊线程', icon: Users },
};

const SERIES_NAMES: Record<string, string> = {
  'crossborder.flows.northbound_net': '北向资金净流入',
  'crossborder.flows.north': '北向跨境资金流',
  'crossborder.flows.south': '南向跨境资金流',
  'market.cn_equity.turnover': '沪深两市成交额',
  'macro.lpr.1y': '1 年期 LPR',
  'macro.lpr.5y': '5 年期 LPR',
  'macro.usdcny': '美元兑人民币',
  'macro.cfsi': '金融压力指数 CFSI',
};

const URI_SCHEMES = 'series|ev|kb|mem|ws|web|view|run|bb|wiki|brainstorm';
const URI_PATTERN = `(?:${URI_SCHEMES}):\\/\\/[^\\s，。；、）)】\\][\`"'<>]+`;
export const URI_RE = new RegExp(`(${URI_PATTERN})`, 'g');

export interface ParsedUri {
  scheme: UriScheme;
  path: string;
  meta: (typeof SCHEME_META)[UriScheme];
}

export function parseUri(uri: string): ParsedUri | null {
  const match = /^([a-z]+):\/\/(.+)$/.exec(uri.trim());
  if (!match) return null;
  const scheme = match[1] as UriScheme;
  const meta = SCHEME_META[scheme];
  if (!meta) return null;
  return { scheme, path: match[2], meta };
}

/** 把裸句柄转成人话；合成型 id 只显示类型，语义型路径才展示内容。 */
export function humanizeUri(uri: string): string {
  const parsed = parseUri(uri);
  if (!parsed) return uri;
  if (parsed.scheme === 'series' && SERIES_NAMES[parsed.path]) return SERIES_NAMES[parsed.path];
  if (parsed.scheme === 'web') {
    try {
      return new URL(parsed.path).hostname;
    } catch {
      return parsed.meta.label;
    }
  }
  if (parsed.scheme === 'ws') {
    const name = parsed.path.split('/').filter(Boolean).pop();
    return name ? `${parsed.meta.label} · ${name}` : parsed.meta.label;
  }
  if (parsed.scheme === 'series') {
    const path = parsed.path.replace(/[._]/g, ' ');
    const short = path.length > 22 ? `${path.slice(0, 22)}…` : path;
    return `${parsed.meta.label} · ${short}`;
  }
  // ev / view / run / kb / mem / bb / wiki / brainstorm：id 是机器编号，正文里只留类型。
  return parsed.meta.label;
}

/** 把 Markdown 正文里的裸 URI（含被反引号包住的）换成可读文本，降低长对话的辨认成本。 */
export function humanizeUrisInText(text: string): string {
  // 模型常把句柄写成 `kb://...`；先去掉反引号，否则替换后的文字仍会被当成行内代码。
  const unwrapped = text.replace(new RegExp('`\\s*(' + URI_PATTERN + ')\\s*`', 'g'), '$1');
  return unwrapped.replace(URI_RE, (uri) => humanizeUri(uri));
}
