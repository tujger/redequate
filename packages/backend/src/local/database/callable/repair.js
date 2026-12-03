import {requestListenerHook} from "../../../common";

export default function repair({backend, args}) {
    return requestListenerHook(backend, "onRepair", ...args);
}
