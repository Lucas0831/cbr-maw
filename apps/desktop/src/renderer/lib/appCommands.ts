import { useNavigate } from '@tanstack/react-router';
import { useCallback } from 'react';
import { useCaseStore } from '../store/case';
import { useRunStore } from '../store/run';
import { useUiStore } from '../store/ui';
import { buildCommandTable } from './commands';
import { useSetSpace } from './nav';
import { isSpace, SPACE_META, type SpaceId } from './spaces';

/**
 * Cmd+K、侧栏 agent 与页面动作共用的命令执行器。
 * `source='agent'` 时只放行 L0，L1/L2 必须经 ask_human 由人点击。
 */
export function useAppCommand() {
  const setSpace = useSetSpace();
  const navigate = useNavigate();
  const setAsOf = useCaseStore((s) => s.setAsOf);
  const setCurrentCard = useCaseStore((s) => s.setCurrentCard);
  const clearRunEvents = useRunStore((s) => s.clearRunEvents);

  return useCallback(
    (id: string, source: 'human' | 'agent' = 'human'): boolean => {
      const command = buildCommandTable({
        spaces: (Object.keys(SPACE_META) as SpaceId[]).map((spaceId) => ({
          id: spaceId,
          label: SPACE_META[spaceId].label,
          hint: SPACE_META[spaceId].hint,
        })),
      }).find((item) => item.id === id);
      if (!command) return false;
      if (source === 'agent' && command.risk !== 'L0') return false;

      if (id.startsWith('ui.navigate.')) {
        const next = id.slice('ui.navigate.'.length);
        if (isSpace(next)) setSpace(next);
        return true;
      }

      switch (id) {
        case 'ui.new_investigation':
          clearRunEvents();
          setCurrentCard(null);
          void navigate({ to: '/$space', params: { space: 'investigation' }, search: {} });
          return true;
        case 'ui.open_ai':
          setSpace('ai');
          return true;
        case 'ui.restart_tutorial':
          useUiStore.getState().resetChecklist();
          return true;
        case 'ui.open_welcome':
          useUiStore.getState().openWelcome();
          return true;
        case 'ui.go_now':
          setAsOf(new Date().toISOString());
          setSpace('situation');
          return true;
        case 'ui.run_doctor':
          setSpace('doctor');
          return true;
        default:
          return false;
      }
    },
    [clearRunEvents, navigate, setAsOf, setCurrentCard, setSpace],
  );
}
