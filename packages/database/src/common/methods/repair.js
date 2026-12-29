import validatePath from "../helpers/validatePath";

export default async function repair(backend, path) {
    validatePath(path);
    return backend.request("database.repair", path);
}
