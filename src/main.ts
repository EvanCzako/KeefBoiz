import Phaser from 'phaser';
import { setUpCoop } from './coop';
import { GameScene, randomSeed, type GameSceneData } from './game/GameScene';
import { HostSession, type Session } from './net/sessions';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0d0b12',
  pixelArt: true,
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
});

const seedParam = new URLSearchParams(location.search).get('seed');
const seed = seedParam && /^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : randomSeed();
let session: Session = new HostSession(seed);

const sceneData = (): GameSceneData => ({
  session,
  onNewMapKey: () => {
    const next = session.newMap(randomSeed());
    if (next) play(next);
  },
  onLevelLost: () => {
    const again = session.newMap(session.sim.seed);
    if (again) play(again);
  },
});

function play(next: Session): void {
  session = next;
  game.scene.start('game', sceneData());
}

game.scene.add('game', GameScene, true, sceneData());
setUpCoop({ session: () => session, play });

// Handy for poking at the game from the browser console.
if (import.meta.env.DEV) Object.assign(window, { game });
