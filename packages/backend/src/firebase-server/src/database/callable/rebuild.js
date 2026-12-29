import {HttpsError} from "firebase-functions/v2/https";
import backend from "../../backend";
import authorize from "../../common/authorize";
import {database} from "../../common/firebase";
import onCall from "../../common/onCall";
import throwDatabaseError from "../../common/throwDatabaseError";

export default onCall(async request => {
    const data = request.data;
    const [path, checkpoint] = Array.isArray(data?.[0]) ? data : [data];
    await authorize({...request, data: {path}}, database, {adminOnly: true});
    try {
        if (checkpoint === undefined) return await backend.request("database.rebuild", path);
        const position = checkpoint?.index === -1 && checkpoint.key === null
            ? {...checkpoint, key: undefined}
            : checkpoint;
        return await backend.request("database.rebuild", path, position);
    } catch (error) {
        if (error?.code === "database/not-found") throw new HttpsError("not-found", error.message);
        if (error?.code === "backend/not-implemented") throw new HttpsError("unimplemented", error.message);
        throwDatabaseError(error, "Database rebuild failed.", {timeouts: false});
    }
});
