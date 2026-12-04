import type BackendBase from "../../../backend/src/common/BackendBase";
import type {DatabaseOrder} from "./DatabaseOrder";

/** A literal name or one string-valued field. */
export type DatabasePathSegment = string | {[key: string]: string};
export type DatabaseValue = null | boolean | number | string | DatabaseValue[] | {[key: string]: DatabaseValue};
export type DatabaseQueryValue = null | boolean | number | string;
export type DatabaseErrorHandler = (error: unknown, reason: string, context: Record<string, unknown>) => void;

export interface DatabaseEntry {
    key: string;
    /** Captured cursor branches, excluding the final key wildcard. */
    params?: Record<string, string>;
    value: DatabaseValue;
}

/** Group heading: key is the configured group string. */
export interface DatabaseGroupEntry {
    key: string;
}

export interface DatabaseOptions extends Record<string, unknown> {
    onError?: DatabaseErrorHandler;
}

export interface DatabaseListenerOptions extends DatabaseOptions {
    backend?: BackendBase;
    onChange?: (value: DatabaseValue | undefined) => void;
    /** Only children whose keys sort strictly after the initial maximum key; no initial replay. */
    onChildAdd?: (entry: DatabaseEntry) => void;
    onChildChange?: (entry: DatabaseEntry) => void;
    onChildRemove?: (entry: DatabaseEntry) => void;
    orderBy?: DatabasePathSegment[];
}

export interface DatabaseReadOptions extends DatabaseOptions {
    backend?: BackendBase;
    equalTo?: DatabaseQueryValue;
    /** Defaults to ascending order. */
    order?: DatabaseOrder;
    orderBy?: DatabasePathSegment[];
    /** Inclusive query bounds. */
    start?: DatabaseQueryValue;
    end?: DatabaseQueryValue;
    /** Return unique immediate child keys, without their values or query filters. */
    shallow?: boolean;
}

/** Initial position: index -1, key undefined, finished false. */
export interface DatabaseCursorPosition {
    readonly finished: boolean;
    readonly index: number;
    readonly key: string | undefined;
    /** Captured branch parameters of the last returned record. */
    readonly params?: Readonly<Record<string, string>>;
}

export interface CursorStatus {
    /** Authenticated user for the last checkpoint write, if available. */
    userId: string | null;
    checkpoint: DatabaseCursorPosition | null;
    count: number;
    startedAt: number | null;
    updatedAt: number | null;
    finishedAt: number | null;
    state: "ready" | "running" | "failed";
    error?: {code: string; message: string};
    /** Proposed changes from completed pages of a browser all() run. */
    updates?: Map<DatabasePathSegment[], DatabaseValue>;
}

export interface DatabaseCursorEvent {
    entry: DatabaseEntry;
    type: "add" | "change" | "remove";
}

export interface DatabaseCursorSubscription {
    readonly active: boolean;
    readonly added: number;
    readonly changed: number;
    /** Owning cursor ID; independent subscriptions of one cursor share it. */
    readonly id: string;
    readonly removed: number;
    readonly subscribed: Date;

    unsubscribe(): void;
}

/**
 * Shares read query fields. Cursor string starts without an end include the
 * matching prefix; equalTo excludes start/end but can accompany date bounds.
 */
export interface DatabaseCursorOptions extends DatabaseReadOptions {
    /** Headings count as entries, in addition to the requested page size. */
    group?: string;
    /**
     * Runs sequentially on deep copies. Undefined leaves storage and the read value
     * unchanged; null deletes; any other result replaces the value and is reread.
     * A record moved beyond the continuation can be handled again before composition deduplication.
     */
    handle?: (entry: DatabaseEntry) => DatabaseValue | void | Promise<DatabaseValue | void>;
    /** Shallow projection belongs to read, not cursor. */
    shallow?: never;
    /** Inclusive date bounds: Firebase uses key time; Local uses an explicit timestamp field. */
    startDate?: Date;
    /** Includes the entire millisecond. */
    endDate?: Date;
}
