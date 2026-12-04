import React from 'react';
import {AccountAction, WebContentPanel} from '../src/web/ConnectWebShell.tsx';
import {ExperienceEntryView} from './ExperienceEntryView.tsx';

const layout = {Panel: WebContentPanel, Action: AccountAction,
  Status: ({children}: {children: React.ReactNode}) => <p role="status">{children}</p>};

export function ExperienceEntry(props: Omit<React.ComponentProps<typeof ExperienceEntryView>, 'layout'>) {
  return <ExperienceEntryView {...props} layout={layout}/>;
}
