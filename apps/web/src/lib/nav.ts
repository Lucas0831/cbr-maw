import { useNavigate } from '@tanstack/react-router';
import type { SpaceId } from './spaces';

/** 跳转工作空间。路径是唯一真源，store 不再保存 space。 */
export function useSetSpace() {
  const navigate = useNavigate();
  return (space: SpaceId) => {
    void navigate({ to: '/$space', params: { space } });
  };
}
