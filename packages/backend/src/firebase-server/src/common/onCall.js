import {HttpsError, onCall as firebaseOnCall} from "firebase-functions/v2/https";
import userContext from "./userContext";

const withUser = handler => function (request, ...args) {
    return userContext.run(request.auth?.uid, async () => {
        try {
            return await handler.call(this, request, ...args);
        } catch (error) {
            if (error instanceof HttpsError) console.warn("[Backend:Callable]", error.code, error.message);
            throw error;
        }
    });
};

export default function onCall(optionsOrHandler, handler) {
    return typeof optionsOrHandler === "function"
        ? firebaseOnCall(withUser(optionsOrHandler))
        : firebaseOnCall(optionsOrHandler, withUser(handler));
}
