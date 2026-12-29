import {fail} from "../../../common";
import parsePath from "../../../database/src/common/helpers/parsePath";
import {resolveParsedPath} from "../../../database/src/common/helpers/resolvePath";
import * as handlers from "./handlers";

export {handlers};
export {default as BackendListener} from "./BackendListener";
export {default as BackendBase} from "./BackendBase";

export async function requestListenerHook(backend, hook, ...args) {
    const repair = hook === "onRepair";
    if (repair && args.length !== 1) fail("database/invalid-argument", "Expected (path).");
    const [path, checkpoint] = args;
    const parsed = parsePath(path);
    const fields = parsed.segments.slice(1);
    if (repair && (!fields.length || fields.some(({value}) => typeof value !== "string"))) {
        fail("database/invalid-argument", "Repair requires an array path with named record keys.");
    }
    const target = repair ? {...parsed, path: parsed.path.slice(0, -1)} : parsed;
    const address = resolveParsedPath(target);
    if (!address) fail("database/invalid-argument", "Expected a non-empty collection path.");
    const [collection] = address.split("/", 1);
    const Listener = handlers[collection];
    if (!Listener) fail("database/not-found", "No handler matches the collection path.");
    const listener = new Listener(backend);
    if (typeof listener[hook] !== "function") {
        fail("backend/not-implemented", `${Listener.name} (collection "${collection}") does not implement ${hook}.`);
    }
    const params = Object.fromEntries(fields.filter(({value}) => typeof value === "string")
        .map(({name, value}) => [name, value]));
    if (hook === "onRebuild") {
        const event = checkpoint === undefined ? {params} : {params, checkpoint};
        return (await listener.onRebuild(event)) ?? null;
    }
    return (await listener.onRepair({params})) ?? null;
}
