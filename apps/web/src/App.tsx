import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { WelcomeOverlay } from './features/onboarding/WelcomeOverlay';
import { TutorialSpotlight } from './features/tutorial/TutorialSpotlight';
import { MonitorView } from './features/monitor/MonitorView';
import { InvestigationView } from './features/investigation/InvestigationView';
import { SituationView } from './features/situation/SituationView';
import { LibraryView } from './features/library/LibraryView';
import { ExperimentsView } from './features/experiments/ExperimentsView';
import { SettingsView } from './features/settings/SettingsView';
import { useAppStore } from './store/useAppStore';

const queryClient = new QueryClient();

export const App: React.FC = () => {
  const space = useAppStore((s) => s.space);

  return (
    <QueryClientProvider client={queryClient}>
      <AppShell>
        {space === 'monitor' && <MonitorView />}
        {space === 'investigation' && <InvestigationView />}
        {space === 'situation' && <SituationView />}
        {space === 'library' && <LibraryView />}
        {space === 'experiments' && <ExperimentsView />}
        {space === 'settings' && <SettingsView />}
      </AppShell>
      <WelcomeOverlay />
      <TutorialSpotlight />
    </QueryClientProvider>
  );
};

export default App;
