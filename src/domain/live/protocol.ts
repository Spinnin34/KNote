import type { WorkspacePage } from '../workspace/types';
import type { AgentEvent } from './agents';
import type { BoardDraft } from './board-drafts';
import type { PagePatch } from './page-patch';

/** Says which screen sends a request, so that it is not told about its own changes. */
export const LIVE_CLIENT_HEADER = 'X-KNote-Client';

/** A person as others see them. The id is a public alias, never the account identifier. */
export interface LivePerson { id: string; username: string | null; name: string; picture: string | null }
export interface LiveMember extends LivePerson {
  role: 'owner' | 'editor';
  status: 'accepted' | 'pending';
  /** The access comes from the folder that contains the page. */
  inherited: boolean;
}

/** Where someone is working inside a page. Every kind of page uses the parts it understands. */
export interface LiveCursor {
  /** Text position inside the editor, and the other end of the selection. */
  at?: number;
  from?: number;
  /** The row, card or task that is open or being edited. */
  entry?: string;
  /** The same position refers to the text of that entry. */
  inEntry?: boolean;
  /** Selection on a whiteboard. */
  selected?: string[];
}

/** The pointer on a whiteboard moves too often to travel with the rest. */
export interface LivePointer { x: number; y: number; down?: boolean; laser?: boolean }

export interface LivePageRef { owner: string; page: string }
export interface LiveSharedPage extends LivePageRef { revision: number; root: boolean; people: LiveMember[]; content: WorkspacePage }
export interface LiveOwnPage { page: string; revision: number; people: LiveMember[] }
export interface LiveInvitation { id: string; from: LivePerson; title: string; type: WorkspacePage['type']; createdAt: number }
export interface LiveLibrary { me: LivePerson; own: LiveOwnPage[]; shared: LiveSharedPage[]; invitations: LiveInvitation[] }

export type LiveEvent =
  | { type: 'ready' }
  | { type: 'library' }
  /** Something outside this screen changed the person's own space: a connected agent, or another device of theirs. */
  | { type: 'workspace'; device?: true }
  | AgentEvent
  | ({ type: 'change'; client: string; from: number; revision: number; patch: PagePatch } & LivePageRef)
  | ({ type: 'stale'; revision: number } & LivePageRef)
  /** The time is the one of the device where it happened, to repeat the movement at its pace. */
  | ({ type: 'draft'; client: string; time?: number } & BoardDraft & LivePageRef)
  | { type: 'pointer'; client: string; time?: number; pointer: LivePointer | null }
  | { type: 'presence'; client: string; person: LivePerson; at: LivePageRef | null; cursor: LiveCursor | null };
