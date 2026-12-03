import parsePath from "./helpers/parsePath";

export default async function deleteRecord(path, options, run, superDelete) {
    return run(() => superDelete(parsePath(path).path), options, "delete", {path});
}
