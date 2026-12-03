import validatePath from "../helpers/validatePath";

export default async function rebuild(backend, path) {
    validatePath(path);
    return backend.request("database.rebuild", path);
}
