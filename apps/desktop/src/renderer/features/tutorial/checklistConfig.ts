import type { Placement } from 'react-joyride';
import type { SpaceId } from '../../lib/spaces';
import type { ChecklistTaskId } from '../../store/ui';

export interface SpotlightStepDef {
  target: string;
  title: string;
  body: string;
  placement?: Placement;
}

export interface ChecklistTaskDef {
  id: ChecklistTaskId;
  title: string;
  description: string;
  space: SpaceId;
  search?: { section?: 'preferences' | 'model' | 'data' | 'arena' | 'advanced' };
  steps: SpotlightStepDef[];
}

export const CHECKLIST_TASKS: ReadonlyArray<ChecklistTaskDef> = [
  {
    id: 'model',
    title: '接入模型',
    description: '填入平台密钥或连接本地模型。',
    space: 'settings',
    search: { section: 'model' },
    steps: [
      {
        target: 'settings-model-workbench',
        title: '接入模型',
        body: '左侧选平台，中间填密钥并测试连通，右侧可按环节分别指定模型。',
        placement: 'left',
      },
    ],
  },
  {
    id: 'data',
    title: '确认工作区数据',
    description: '核对本地数据覆盖，缺失时上传或刷新采集。',
    space: 'library',
    steps: [
      {
        target: 'library-ingest',
        title: '查看数据覆盖与来源',
        body: '这里看数据覆盖与来源状态。缺数据时上传文件或刷新采集。',
        placement: 'bottom',
      },
    ],
  },
  {
    id: 'situation',
    title: '巡检今日态势',
    description: '看压力位置、高压概率与六维分布。',
    space: 'situation',
    steps: [
      {
        target: 'situation-today',
        title: '今天的态势',
        body: '顶部三块列出当前压力位置、进入高压概率与今日待办。',
        placement: 'bottom',
      },
      {
        target: 'situation-dims',
        title: '六维压力结构',
        body: '雷达与右栏标出六维分布。缺数据的维度直接标出，不会填成 0。',
        placement: 'top',
      },
    ],
  },
  {
    id: 'investigation',
    title: '发起一次协同研判',
    description: '跑一次三主体研判，查看过程板。',
    space: 'investigation',
    steps: [
      {
        target: 'investigation-run',
        title: '启动协同研判',
        body: '确认数据截止日与协作模式后，点这里开始研判。',
        placement: 'bottom-end',
      },
      {
        target: 'investigation-process',
        title: '看懂过程板',
        body: '六列对应六个阶段，每一格都能点开核查证据。',
        placement: 'right',
      },
    ],
  },
  {
    id: 'shortcuts',
    title: '试一次命令面板',
    description: '用快捷键直达任意页面或发起研判。',
    space: 'situation',
    steps: [
      {
        target: 'quick-search',
        title: '命令面板',
        body: '按快捷键打开命令面板，可直接跳转页面或新建研判。',
        placement: 'bottom',
      },
    ],
  },
];
