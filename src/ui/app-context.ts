// The two objects every part of the page shares, and hooks for reading them.
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Player, PlayerStatus } from '../audio/player.ts';
import type { ProjectStore } from '../project/project-store.ts';
import { changeNode, type LineNode, type NodeId, type Project } from '../project/project.ts';

export interface AppServices {
  store: ProjectStore;
  player: Player;
}
export const ServicesContext = createContext<AppServices | null>(null);

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('ServicesContext is missing.');
  return services;
}

export function useProject(): Project {
  const { store } = useServices();
  return useSyncExternalStore(store.subscribe, store.get);
}

export function usePlayerStatus(): PlayerStatus {
  const { player } = useServices();
  return useSyncExternalStore(player.subscribe, player.getStatus);
}

/** Changes one node. Calls that share a gesture name count as one step to undo. */
export type ChangeNode = (change: (node: LineNode) => LineNode, gesture?: string) => void;

interface NodeAccess {
  node: LineNode;
  change: ChangeNode;
  endGesture(): void;
  /** Takes back everything since the gesture began. */
  cancelGesture(): void;
}

export function useNode(id: NodeId): NodeAccess {
  const { store } = useServices();
  const node = useProject().nodes[id];
  return {
    node,
    change: (change, gesture) => store.change(project => changeNode(project, id, change), gesture),
    endGesture: store.endGesture,
    cancelGesture: store.cancelGesture,
  };
}
