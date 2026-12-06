// Which part of the app to show, from what the server and this phone know. The server is the
// source of truth for the account; the two "asked" flags are this phone's own.
export type Stage = 'welcome' | 'disclosure' | 'connect' | 'notifications' | 'app';

export type StageInput = {
  signedIn: boolean;
  onboarded: boolean;
  connected: boolean;
  connectSkipped: boolean;
  notificationsAsked: boolean;
};

export function stageFor(s: StageInput): Stage {
  if (!s.signedIn) return 'welcome';
  if (!s.onboarded) return 'disclosure';
  if (!s.connected && !s.connectSkipped) return 'connect';
  if (!s.notificationsAsked) return 'notifications';
  return 'app';
}
