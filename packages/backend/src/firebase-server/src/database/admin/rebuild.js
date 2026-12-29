import {requestListenerHook} from "../../../../common";

export default function rebuild(...args) {
    return requestListenerHook(this, "onRebuild", ...args);
}
