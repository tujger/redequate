import {requestListenerHook} from "../../../common";

export default function rebuild({backend, args: [path]}) {
    return requestListenerHook(backend, "onRebuild", path);
}
