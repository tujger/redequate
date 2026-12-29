import {requestListenerHook} from "../../../common";

export default function rebuild({backend, args}) {
    return requestListenerHook(backend, "onRebuild", ...args);
}
