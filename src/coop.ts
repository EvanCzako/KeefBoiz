import type { HostMessage, Link } from './net/protocol';
import { joinRoom, openRoom, tidyCode } from './net/room';
import { GuestSession, HostSession, type Session } from './net/sessions';

const STALLED_MS = 1500;

interface Game {
  /** Whatever is being played now. */
  session(): Session;
  play(session: Session): void;
}

/** Connects the co-op panel in index.html to the game. */
export function setUpCoop(game: Game): void {
  const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const menu = element('coop-menu');
  const status = element('coop-status');
  const hostButton = element<HTMLButtonElement>('host');
  const form = element<HTMLFormElement>('join');
  const codeInput = element<HTMLInputElement>('code');

  const show = (text: string, showMenu: boolean) => {
    status.textContent = text;
    menu.hidden = !showMenu;
  };

  async function host(): Promise<void> {
    show('Opening a room…', false);
    let code: string;
    const waiting = () => show(`Room code: ${code}. Waiting for a friend…`, false);
    try {
      code = await openRoom((link) => {
        const session = game.session();
        if (!(session instanceof HostSession) || session.hasGuest) {
          link.send({ type: 'full' });
          return;
        }
        // Not `session`, since the host may have moved to a new map by then.
        link.onClose = () => {
          const current = game.session();
          if (current instanceof HostSession) current.removeGuest();
          waiting();
        };
        session.addGuest(link);
        show(`Room code: ${code}. Your friend is here!`, false);
      });
      waiting();
    } catch (error) {
      show(messageOf(error), true);
    }
  }

  async function join(code: string): Promise<void> {
    show(`Joining ${code}…`, false);
    try {
      playAsGuest(await joinRoom(code), code);
    } catch (error) {
      rememberRoom(null);
      show(messageOf(error), true);
    }
  }

  function playAsGuest(link: Link, code: string): void {
    let session: GuestSession | null = null;
    let lastHeard = performance.now();
    let goodbye = 'Lost the connection to your friend';
    const watch = setInterval(() => {
      const stalled = performance.now() - lastHeard > STALLED_MS;
      show(stalled ? "Waiting for your friend. Their window may be hidden." : `Playing in room ${code}`, false);
    }, 500);

    link.onMessage = (data) => {
      const message = data as HostMessage;
      lastHeard = performance.now();
      if (message.type === 'tick') session?.receive(message);
      if (message.type === 'full') {
        goodbye = 'That room already has two players';
        link.close();
      }
      if (message.type === 'welcome') {
        session = new GuestSession(link, message);
        game.play(session);
        rememberRoom(code); // so that reloading the page rejoins
      }
    };
    link.onClose = () => {
      clearInterval(watch);
      rememberRoom(null);
      show(goodbye, true);
      if (session) game.play(new HostSession(session.sim.seed)); // carry on alone
    };
  }

  hostButton.addEventListener('click', () => {
    hostButton.blur();
    void host();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    codeInput.blur();
    const code = tidyCode(codeInput.value);
    codeInput.value = ''; // it's full, so a second try couldn't be typed
    if (code) void join(code);
  });
  // Otherwise the game takes the letters it uses as controls.
  codeInput.addEventListener('keydown', (event) => event.stopPropagation());

  const invited = new URLSearchParams(location.search).get('join');
  if (invited) void join(tidyCode(invited));
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function rememberRoom(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set('join', code);
  else url.searchParams.delete('join');
  history.replaceState(null, '', url);
}
