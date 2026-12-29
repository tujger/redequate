import validatePath from "../helpers/validatePath";

export default async function rebuild(backend, path, checkpoint) {
    validatePath(path);
    return backend.request("database.rebuild", path, ...(checkpoint === undefined ? [] : [checkpoint]));
}
