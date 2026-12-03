import {ref, set, remove} from "firebase/database";
import FirebaseCursor from "../../firebase/cursor";
import {database, firebase, sdkDatabase, backend} from "../../../../../src/__tests__/common";
import {databaseContract} from "../common/databaseContract";

databaseContract(() => {
    const collection = "database_test";
    const path = [collection];
    return {
        db: database,
        rawCursor: options => new FirebaseCursor(path, options, {backend, database, firebase}),
        path,
        record: key => [...path, {id: key}],
        put: (key, value) => set(ref(sdkDatabase, `${collection}/${key}`), value),
        remove: key => remove(ref(sdkDatabase, `${collection}/${key}`))
    };
});
