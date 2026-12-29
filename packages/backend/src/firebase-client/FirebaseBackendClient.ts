import type {FirebaseApp} from "firebase/app";
import type {Functions} from "firebase/functions";
import {increment, serverTimestamp} from "firebase/database";
import {getFunctions, httpsCallable} from "firebase/functions";
import resolvePath from "../../../database/src/common/helpers/resolvePath";
import {BackendBase} from "../common";

export default class FirebaseBackendClient extends BackendBase {
    protected _functions: Functions;

    constructor({firebase}: {firebase: {app: FirebaseApp}}) {
        super();
        this._functions = getFunctions(firebase.app);
    }

    get TIMESTAMP() {
        return serverTimestamp();
    }

    increment(n: number) {
        return increment(n);
    }

    async request(name: string, ...args: unknown[]): Promise<unknown> {
        const serializedArgs = args.map(arg => {
            if (!(arg instanceof Map)) return arg;
            return Object.fromEntries([...arg].map(([key, value]) => [
                Array.isArray(key) ? resolvePath(key) : key,
                value
            ]));
        });
        const endpoint = name.replaceAll(".", "-");
        const func = httpsCallable(this._functions, endpoint);
        const payload = serializedArgs.length > 1 ? serializedArgs : serializedArgs[0];
        return func(payload).then(result => result.data);
    }
}
