import Phaser from 'phaser';
import type { GameController } from '../state/GameController';
import { IsoScene } from './IsoScene';

export interface PhaserHandle {
  game: Phaser.Game;
  destroy: () => void;
}

/**
 * Boot Phaser inside a React-owned container. React handles panels and HUD;
 * Phaser owns rendering, camera and map input for the isometric world.
 */
export function createPhaserGame(
  parent: HTMLElement,
  controller: GameController,
): PhaserHandle {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: Math.max(1, parent.clientWidth || window.innerWidth),
    height: Math.max(1, parent.clientHeight || window.innerHeight),
    backgroundColor: '#1c5260',
    transparent: false,
    antialias: true,
    banner: false,
    scene: [new IsoScene(controller)],
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.NO_CENTER,
    },
    render: {
      antialias: true,
    },
  });

  return {
    game,
    destroy: () => {
      game.destroy(true);
    },
  };
}
