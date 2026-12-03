import type BackendBase from "./BackendBase";
import type {DatabasePath} from "../../../database/src/common/DatabaseTypes";

export interface BackendListenerValueEvent {
    params: Record<string, string>;
    value: unknown;
}

export interface BackendListenerUpdateEvent extends BackendListenerValueEvent {
    previous: unknown;
}

export default abstract class BackendListener {
    protected constructor(readonly path: DatabasePath, protected readonly backend: BackendBase) {}

    declare onCreate?: (event: BackendListenerValueEvent) => unknown;
    declare onDelete?: (event: BackendListenerValueEvent) => unknown;
    declare onUpdate?: (event: BackendListenerUpdateEvent) => unknown;
    declare onRepair?: (params?: Record<string, string>) => Promise<unknown>;
    declare onRebuild?: () => Promise<unknown>;
}
