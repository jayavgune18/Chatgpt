import { AppError } from "../utils/AppError.js";

const formatZodIssues = (issues) =>
    issues.map((issue) => ({
        field: issue.path.join(".") || "request",
        message: issue.message,
    }));

export const validate = (schemas = {}) => (req, _res, next) => {
    try {
        const validated = {};

        if (schemas.body) {
            const result = schemas.body.safeParse(req.body ?? {});
            if (!result.success) {
                throw new AppError("Invalid request body", 400, {
                    code: "VALIDATION_ERROR",
                    details: formatZodIssues(result.error.issues),
                });
            }
            validated.body = result.data;
        }

        if (schemas.params) {
            const result = schemas.params.safeParse(req.params ?? {});
            if (!result.success) {
                throw new AppError("Invalid route parameters", 400, {
                    code: "VALIDATION_ERROR",
                    details: formatZodIssues(result.error.issues),
                });
            }
            validated.params = result.data;
        }

        if (schemas.query) {
            const result = schemas.query.safeParse(req.query ?? {});
            if (!result.success) {
                throw new AppError("Invalid query parameters", 400, {
                    code: "VALIDATION_ERROR",
                    details: formatZodIssues(result.error.issues),
                });
            }
            validated.query = result.data;
        }

        req.validated = validated;
        next();
    } catch (err) {
        next(err);
    }
};
