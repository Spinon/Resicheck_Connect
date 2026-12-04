import React, {useLayoutEffect, useState} from 'react';
import {resolveActiveExperience, type Experience} from '../src/active-experience.ts';
import {AccountAction, WebContentPanel} from '../src/web/ConnectWebShell.tsx';

type Directory = Parameters<typeof resolveActiveExperience>[1];
const labels = {patient:'Cliente', staff:'Funcionário', manager:'Gestor', 'platform-admin':'ADM Geral'} as const;

export function ExperienceEntry({accountId, directory, adminReady, onAdmin, onCompanies, onLink,
  onSettings, onChat, onInbox, onTeam, onMore, onRetry}: {
  accountId: string; directory: Directory; adminReady: boolean; onAdmin?: () => void;
  onCompanies: () => void; onLink: () => void; onSettings: () => void;
  onChat: (id: string) => void; onInbox: (id: string) => void; onTeam: (id: string) => void;
  onMore: () => void; onRetry: () => void;
}) {
  const [previous, setPrevious] = useState<Experience>();
  const result = resolveActiveExperience(accountId, directory, adminReady ? !!onAdmin : null, previous);
  const active = result.state === 'active' ? result.experience : undefined;
  // Remember an automatic entry as well as a manual choice. A later directory
  // refresh must ask before moving the user away from a revoked destination.
  useLayoutEffect(() => {
    if (active && (previous?.role !== active.role || previous.companyId !== active.companyId
      || previous.accountId !== active.accountId)) setPrevious(active);
  }, [active, previous]);

  const settings = <AccountAction label="Configurações" icon="user" onClick={onSettings}/>;
  if (result.state === 'unavailable') {
    const partial = directory.memberCursor !== null;
    return <WebContentPanel title="Sua conta">
      {directory.busy || !adminReady ? <p role="status">Carregando seus acessos…</p>
        : <AccountAction label={partial ? 'Carregar mais vínculos' : 'Atualizar vínculos'} icon="refresh"
            onClick={partial ? onMore : onRetry}/>}
      {settings}
    </WebContentPanel>;
  }
  if (result.state === 'unlinked') return <WebContentPanel title="Sua conta">
    <AccountAction label="Vincular empresa" icon="company" onClick={onLink}/>{settings}
  </WebContentPanel>;
  if (result.state === 'choose') return <WebContentPanel title="Como deseja entrar?">
    {result.choices.map(choice => <AccountAction key={choice.role + '/' + choice.companyId}
      icon={choice.role === 'platform-admin' ? 'user' : 'company'}
      label={choice.companyName ? labels[choice.role] + ' · ' + choice.companyName : labels[choice.role]}
      onClick={() => setPrevious(choice)}/>)}
    {settings}
  </WebContentPanel>;

  const experience = result.experience;
  const company = experience.companyId;
  const ownChat = company !== null && directory.members.some(m => m.companyId === company &&
    m.role === 'patient' && m.state === 'active' && m.conversationId) &&
    !directory.members.some(m => m.companyId === company && m.role === 'staff' && m.state === 'active');
  return <WebContentPanel title={labels[experience.role]} description={experience.companyName ?? undefined}>
    {experience.role === 'platform-admin' && onAdmin && <AccountAction label="Abrir administração"
      icon="team" onClick={onAdmin}/>}
    {experience.role === 'patient' && ownChat && <AccountAction label="Meu chat" icon="chat"
      onClick={() => onChat(experience.companyId)}/>}
    {experience.role === 'staff' && <AccountAction label="Atendimentos" icon="chat"
      onClick={() => onInbox(experience.companyId)}/>}
    {experience.role === 'manager' && <AccountAction label="Equipe" icon="team"
      onClick={() => onTeam(experience.companyId)}/>}
    {company !== null && <AccountAction label="Empresas" icon="company" onClick={onCompanies}/>}
    {settings}
  </WebContentPanel>;
}
