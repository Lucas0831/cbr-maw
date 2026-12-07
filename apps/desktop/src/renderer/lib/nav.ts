import { useNavigate } from '@tanstack/react-router';
import type { SpaceId } from './spaces';

/**
 * 跳转工作空间。路径是唯一真源，store 不再保存 space。
 *
 * 必须显式清空 search：TanStack Router 默认继承当前查询串，
 * 研判页的 `?run=` 会被带到其他空间，触发深链接守卫后又被弹回研判页。
 */
export function useSetSpace() {
  const navigate = useNavigate();
  return (space: SpaceId) => {
    void navigate({ to: '/$space', params: { space }, search: {} });
  };
}
