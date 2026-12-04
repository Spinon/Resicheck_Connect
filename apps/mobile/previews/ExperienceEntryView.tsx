import React, {useLayoutEffect, useState} from 'react';
import {resolveActiveExperience, type Experience} from '../src/active-experience.ts';
import type {ConnectIconName} from '../src/ConnectIcon.tsx';

type Directory = Parameters<typeof resolveActiveExperience>[1];
const labels = {patient:'Cliente', staff:'Funcionário', manager:'Gestor', 'platform-admin':'ADM Geral'} as const;

type Layout = {
  Panel: React.ComponentType<{title: string; description?: string; children: React.ReactNode}>;
  Action: React.ComponentType<{label: string; icon: ConnectIconName; onClick: () => void}>;
  Status: React.ComponentType<{children: React.ReactNode}>;
};

export function ExperienceEntryView({layout: {Panel, Action, Status}, accountId, directory, adminReady, selection, requireChoice, staffSelection, onAdmin, onCompanies, onLink,
  onSettings, onChat, onInbox, onTeam, onMore, onRetry}: {
  requireChoice?: boolean;
  staffSelection?: boolean;
  selection?: {previous?: Experience; remember: (value: Experience) => void};
  layout: Layout; accountId: string; directory: Directory; adminReady: boolean; onAdmin?: () => void;
  onCompanies: () => void; onLink: () => void; onSettings: () => void;
  onChat: (id: string) => void; onInbox: (id: string) => void; onTeam: (id: string) => void;
  onMore: () => void; onRetry: () => void;
}) {
  const [localChoice, setLocalChoice] = useState<Experience>();
  const previous = selection ? selection.previous : localChoice;
  const remember = selection?.remember ?? setLocalChoice;
  const result = resolveActiveExperience(accountId, directory, adminReady ? !!onAdmin : null, previous, requireChoice);
  const active = result.state === 'active' ? result.experience : undefined;
  // Remember an automatic entry as well as a manual choice. A later directory
  // refresh must ask before moving the user away from a revoked destination.
  useLayoutEffect(() => {
    if (active && (previous?.role !== active.role || previous.companyId !== active.companyId
      || previous.accountId !== active.accountId)) remember(active);
  }, [active, previous, remember]);

  const settings = <Action label="Configurações" icon="user" onClick={onSettings}/>;
  if (result.state === 'unavailable') {
    const partial = directory.memberCursor !== null;
    return <Panel title="Sua conta">
      {directory.busy || !adminReady ? <Status>Carregando seus acessos…</Status>
        : <Action label={partial ? 'Carregar mais vínculos' : 'Atualizar vínculos'} icon="refresh"
            onClick={partial ? onMore : onRetry}/>}
      {settings}
    </Panel>;
  }
  if (result.state === 'unlinked') return <Panel title="Sua conta">
    <Action label="Vincular empresa" icon="company" onClick={onLink}/>{settings}
  </Panel>;
  if (result.state === 'choose') {
    const staffOnly=staffSelection && result.choices.some(choice=>choice.role==='staff');
    const choices=staffOnly?result.choices.filter(choice=>choice.role==='staff'):result.choices;
    const choosingCompany=directory.staffCompanies==='directory-v1' && choices.every(choice=>choice.role==='staff');
    return <Panel title={choosingCompany?'Por qual empresa deseja atender?':'Como deseja entrar?'}>
      {choices.map(choice => <Action key={choice.role + '/' + choice.companyId}
        icon={choice.role === 'platform-admin' ? 'user' : 'company'}
        label={choice.companyName ? labels[choice.role] + ' · ' + choice.companyName : labels[choice.role]}
        onClick={() => remember(choice)}/>)}
      {settings}
    </Panel>;
  }

  const experience = result.experience;
  const company = experience.companyId;
  const ownChat = company !== null && directory.members.some(m => m.companyId === company &&
    m.role === 'patient' && m.state === 'active' && m.conversationId) &&
    !directory.members.some(m => m.companyId === company && m.role === 'staff' && m.state === 'active');
  return <Panel title={labels[experience.role]} description={experience.companyName ?? undefined}>
    {experience.role === 'platform-admin' && onAdmin && <Action label="Abrir administração"
      icon="team" onClick={onAdmin}/>}
    {experience.role === 'patient' && ownChat && <Action label="Meu chat" icon="chat"
      onClick={() => onChat(experience.companyId)}/>}
    {experience.role === 'staff' && <Action label="Atendimentos" icon="chat"
      onClick={() => onInbox(experience.companyId)}/>}
    {experience.role === 'manager' && <Action label="Equipe" icon="team"
      onClick={() => onTeam(experience.companyId)}/>}
    {company !== null && <Action label="Empresas" icon="company" onClick={onCompanies}/>}
    {settings}
  </Panel>;
}
