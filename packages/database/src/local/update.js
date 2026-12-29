import {validateCollectionPath} from "./helpers/parsePath";

export default async function update(path, changes, options, run, superUpdate) {
    const batch = path instanceof Map;
    return run(() => {
        if (batch) {
            for (const target of path.keys()) validateCollectionPath(target);
            return superUpdate(path);
        }
        validateCollectionPath(path);
        return superUpdate(path, changes);
    }, batch ? changes ?? options : options, "update", batch ? {updates: path} : {path, changes});
}
