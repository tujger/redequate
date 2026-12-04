import type BackendBase from "./BackendBase";
import type {DatabaseCursorPosition, DatabasePathSegment} from "../../../database/src/common/DatabaseTypes";

export interface BackendListenerValueEvent {
    params: Record<string, string>;
    value: unknown;
}

export interface BackendListenerUpdateEvent extends BackendListenerValueEvent {
    previous: unknown;
}

export default abstract class BackendListener {
    protected constructor(readonly path: DatabasePathSegment[], protected readonly backend: BackendBase) {}

    declare onCreate?: (event: BackendListenerValueEvent) => unknown;
    declare onDelete?: (event: BackendListenerValueEvent) => unknown;
    declare onUpdate?: (event: BackendListenerUpdateEvent) => unknown;
    declare onRepair?: (params?: Record<string, string>) => Promise<unknown>;
    declare onRebuild?: (checkpoint?: DatabaseCursorPosition | null) => Promise<unknown>;
}
