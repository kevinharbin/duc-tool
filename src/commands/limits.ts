// SPDX-License-Identifier: GPL-3.0-only
/**
 * Session and file history caps. Core spec section 6.
 * Undo depth is working memory. The revision log is the authored history
 * kept in the project file.
 */

/** Undo and redo stacks. The eleventh push drops the oldest. */
export const UNDO_LIMIT = 10;

/** Characters in one conduit or circuit comment. Core spec section 3. */
export const COMMENT_LIMIT = 500;

/** Last authored revisions kept in project.revisionLog. The file drops older ones. */
export const REVISION_LOG_LIMIT = 50;
