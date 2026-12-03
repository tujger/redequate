import {requestListenerHook} from "../../../../common";

export default function rebuild(path) {
    return requestListenerHook(this, "onRebuild", path);
}
