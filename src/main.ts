import Phaser from 'phaser';
import { GameScene, randomSeed } from './game/GameScene';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0d0b12',
  pixelArt: true,
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
});

const seedParam = new URLSearchParams(location.search).get('seed');
const seed = seedParam && /^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : randomSeed();
game.scene.add('game', GameScene, true, { seed });

// Handy for poking at the game from the browser console.
if (import.meta.env.DEV) Object.assign(window, { game });
