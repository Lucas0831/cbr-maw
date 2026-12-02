import { describe, expect, it } from 'vitest';
import { useA2uiStore } from './index.js';

describe('a2ui-react store', () => {
  it('creates surface and patches components', () => {
    const store = useA2uiStore.getState();
    store.clearSurfaces();
    store.applyMessage({
      type: 'createSurface',
      protocolVersion: 'a2ui/0.9-cbr',
      surfaceId: 's1',
      rootComponentId: 'root',
    });
    store.applyMessage({
      type: 'updateComponents',
      surfaceId: 's1',
      components: [{ id: 'root', component: 'Card', props: { title: 'Test' } }],
    });
    expect(useA2uiStore.getState().surfaces['s1']?.components['root']?.component).toBe('Card');
  });
});
