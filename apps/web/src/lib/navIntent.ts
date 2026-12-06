import { buildCommandTable } from './commands';
import { SPACE_META, type SpaceId } from './spaces';

/**
 * 只处理明确的「动词 + 空间名」导航句，例如「带我去研判」「打开资料库」。
 * 语义模糊或多目标命中时返回 null，交给模型用 Actions 建议，避免误切页。
 */
export function resolveNavIntent(text: string): string | null {
  const normalized = text.replace(/\s+/g, '');
  if (!normalized) return null;

  if (/(回到现在|回到当前|回到实时|回到今天)/.test(normalized)) return 'ui.go_now';
  if (/(重看引导|重看新手|新手引导|新手教程)/.test(normalized)) return 'ui.restart_tutorial';

  const commands = buildCommandTable({
    spaces: (Object.keys(SPACE_META) as SpaceId[]).map((id) => ({
      id,
      label: SPACE_META[id].label,
      hint: SPACE_META[id].hint,
    })),
  });
  const verb = '(去|到|打开|切到|切换到|回到|转到|带我去|跳转到|看看|看一下)';
  const hits = commands.filter((command) => {
    if (!command.id.startsWith('ui.navigate.')) return false;
    const label = command.label.replace('前往 ', '').replace(/\s+/g, '');
    if (!label || !normalized.includes(label)) return false;
    return new RegExp(`${verb}(一下|到|去)?${label}`).test(normalized);
  });

  return hits.length === 1 ? hits[0].id : null;
}
