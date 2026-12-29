import parsePath from "./helpers/parsePath";

export default async function update(path, changes, options, run, superUpdate) {
    const batch = path instanceof Map;
    return run(() => {
        if (batch) return superUpdate(path);
        return superUpdate(parsePath(path).path, changes);
    }, batch ? changes ?? options : options, "update", batch ? {updates: path} : {path, changes});
}
