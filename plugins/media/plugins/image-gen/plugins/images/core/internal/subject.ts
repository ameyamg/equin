/**
 * The task-subject kind of a task launched about an image request
 * (`{ kind: IMAGE_REQUEST_SUBJECT_KIND, id: <igr-…> }`): a thread iterating
 * on that request's images (the Image Studio's). Its conversation's tool calls
 * are `studio` (the origin rule), and a second launch about the same request
 * reuses the task (task-subject).
 */
export const IMAGE_REQUEST_SUBJECT_KIND = "image-gen.request";
