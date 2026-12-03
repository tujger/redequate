import {requestListenerHook} from "../../../../common";

export default function repair(...args) {
    return requestListenerHook(this, "onRepair", ...args);
}
