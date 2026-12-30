import { Peer, type DataConnection } from 'peerjs';
import type { Link } from './protocol';

// Browsers can't find each other on their own. PeerJS's free public server
// introduces them by room code, and after that they talk directly over WebRTC.

const ID_PREFIX = 'pixel-coop-'; // the server is shared with other apps
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O, which look like others
const CODE_LENGTH = 5;
const JOIN_TIMEOUT_MS = 15_000;
const RECONNECT_MS = 3000;
const GIVE_UP_MS = 6000; // on a connection that has dropped, in case it recovers

export const tidyCode = (text: string) => text.trim().toUpperCase();

function randomCode(): string {
  const random = crypto.getRandomValues(new Uint32Array(CODE_LENGTH));
  return [...random].map((n) => LETTERS[n % LETTERS.length]).join('');
}

/** Opens a room and returns its code. `onGuest` is called whenever someone joins. */
export function openRoom(onGuest: (link: Link) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const code = randomCode();
    const peer = new Peer(ID_PREFIX + code);
    closeOnLeaving(peer);
    let opened = false;
    peer.on('open', () => {
      opened = true;
      resolve(code);
    });
    peer.on('error', (error) => {
      if (opened) return; // the room itself is fine
      peer.destroy();
      if (error.type === 'unavailable-id') openRoom(onGuest).then(resolve, reject);
      else reject(new Error("Couldn't reach the matchmaking server"));
    });
    // Players already connected don't need the server, but new ones do.
    peer.on('disconnected', () => {
      if (opened) setTimeout(() => !peer.destroyed && peer.reconnect(), RECONNECT_MS);
    });
    peer.on('connection', (connection) => {
      connection.on('open', () => onGuest(createLink(connection)));
    });
  });
}

/** Set the link's handlers as soon as this resolves, or messages will be missed. */
export function joinRoom(code: string): Promise<Link> {
  return new Promise((resolve, reject) => {
    const peer = new Peer();
    closeOnLeaving(peer);
    let joined = false;
    const fail = (message: string) => {
      if (joined) return;
      clearTimeout(timeout);
      peer.destroy();
      reject(new Error(message));
    };
    const timeout = setTimeout(() => fail("Couldn't connect to your friend"), JOIN_TIMEOUT_MS);
    peer.on('error', (error) =>
      fail(error.type === 'peer-unavailable' ? `No room called ${code}` : "Couldn't connect to your friend"),
    );
    peer.on('open', () => {
      const connection = peer.connect(ID_PREFIX + code, { reliable: true });
      connection.on('open', () => {
        joined = true;
        clearTimeout(timeout);
        resolve(createLink(connection, () => peer.destroy()));
      });
    });
  });
}

function createLink(connection: DataConnection, onClosed = () => {}): Link {
  const link: Link = {
    send: (message) => {
      if (connection.open) void connection.send(message);
    },
    close: () => connection.close(),
    onMessage: () => {},
    onClose: () => {},
  };
  connection.on('data', (data) => link.onMessage(data));
  connection.on('close', () => {
    link.onClose();
    onClosed();
  });
  connection.on('error', () => connection.close());

  // After a crash or lost Wi-Fi nobody says goodbye, and the browser may never call it
  // closed. This isn't set off by a friend whose window is hidden: they still respond.
  let givingUp: ReturnType<typeof setTimeout> | undefined;
  const rtc = connection.peerConnection;
  rtc.addEventListener('iceconnectionstatechange', () => {
    clearTimeout(givingUp);
    if (rtc.iceConnectionState === 'disconnected') givingUp = setTimeout(() => connection.close(), GIVE_UP_MS);
  });
  return link;
}

/** Tells the other player straight away, rather than leaving them to notice. */
function closeOnLeaving(peer: Peer): void {
  addEventListener('pagehide', () => peer.destroy());
}
