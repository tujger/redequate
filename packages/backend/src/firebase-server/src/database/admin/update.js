import {fail} from "../../../../../../common";
import parsePath from "../../../../../../database/src/firebase/helpers/parsePath";
import invalidPath from "../../common/invalidPath";
import {conditionalUpdate} from "./_transaction";

export default async function (path, value, options = {}, ...args) {
    if (args.length) fail("database/invalid-argument", "Expected (path, value, options?).");
    if (value === undefined) fail("database/invalid-argument", "Update requires a value.");
    const address = parsePath(path).address;
    if (invalidPath.test(address)) fail("database/invalid-argument", "Invalid Firebase path.");
    if (options === null || typeof options !== "object" || Array.isArray(options)) {
        fail("database/invalid-argument", "Invalid update options.");
    }
    const database = this.getDatabaseInstance();
    if (options.mode !== undefined) return conditionalUpdate(database, address, value, options);
    if (address) {
        console.debug("[Backend:Admin:Update]", `update [${address}]`);
        await database.ref(address).set(value);
    } else {
        if (!(value instanceof Map)) fail("database/invalid-argument", "Batch updates require a Map.");
        const changes = Object.fromEntries([...value].map(([target, child]) => [parsePath(target).address, child]));
        const paths = Object.keys(changes);
        if (paths.length) console.debug("[Backend:Admin:Update]", `update [${paths.join(", ")}]`);
        await database.ref().update(changes);
    }
    return null;
}

const stringify = value => JSON.parse(JSON.stringify(value, (_, v) => {
    if (v instanceof Map) {
        return Object.fromEntries([...v].map(([key, val]) => [
            Array.isArray(key)
                ? key.map(part =>
                    typeof part === "object" && part !== null
                        ? Object.values(part).join("/")
                        : String(part)
                ).join("/")
                : String(key),
            val
        ]));
    } else {
        return v;
    }
}, 2))
