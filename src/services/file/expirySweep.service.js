//* src/services/file/expirySweep.service.js

import mongoose from "mongoose";

import File from "../../models/file.model.js";

import { matchSizeAndType, removeObject } from "./reservation.service.js";
import { updateAncestorDirectoryStats } from "../directory.service.js";

import { getObjectMetadata } from "../../lib/r2.js";

export const MAX_EXPIRED_FILES_PER_SWEEP = 25;

const findExpiredFiles = async (userId, excludedFileId, refundedOnly) => {
	const filter = {
		userId,
		status: "pending",
		uploadExpiresAt: { $lt: new Date() },
	};

	if (excludedFileId) filter._id = { $ne: excludedFileId };
	if (refundedOnly) filter.refundedAt = { $exists: true };

	return File.find(
		filter,
		"parentDirId size objectKey contentType refundedAt",
	)
		.limit(MAX_EXPIRED_FILES_PER_SWEEP)
		.lean();
};

const classifyExpiredObjects = async (files) => {
	const outcomes = await Promise.all(
		files.map(async (file) => {
			try {
				const fileMetadata = await getObjectMetadata(file.objectKey);

				return [
					String(file._id),
					matchSizeAndType(fileMetadata, file) ? "present" : "absent",
				];
			} catch (error) {
				console.warn(
					`Failed to look up the object for file ${file._id}: ${error.name} ${error.$metadata?.httpStatusCode ?? ""}`.trim(),
				);

				return [String(file._id), "unknown"];
			}
		}),
	);

	return new Map(outcomes);
};

const promoteOrRefundExpiredFiles = async (
	expiredFiles,
	objectOutcomes,
	userId,
	session,
) => {
	const deletedFiles = [];

	for (const file of expiredFiles) {
		const outcome = objectOutcomes.get(String(file._id)) ?? "unknown";
		if (outcome === "unknown") continue;

		const refunded = Boolean(file.refundedAt);
		// Rows are read before this transaction; the filter makes a cancel that lands in between miss the match.
		const rowFilter = {
			_id: file._id,
			userId,
			status: "pending",
			refundedAt: { $exists: refunded },
		};

		// A refunded row is never promoted: its bytes were already given back.
		if (outcome === "present" && !refunded) {
			await File.updateOne(
				rowFilter,
				{
					$set: { status: "ready" },
					$unset: { uploadExpiresAt: "", cancelledAt: "" },
				},
				{ session },
			);
			continue;
		}

		const { deletedCount } = await File.deleteOne(rowFilter, { session });
		if (deletedCount !== 1) continue;

		if (!refunded) {
			await updateAncestorDirectoryStats(
				file.parentDirId,
				{ bytes: -file.size, files: -1 },
				session,
			);
		}
		deletedFiles.push(file);
	}

	return deletedFiles;
};

const releaseExpiredFiles = async (userId, excludedFileId, refundedOnly) => {
	let deletedFiles = [];

	try {
		const expiredFiles = await findExpiredFiles(
			userId,
			excludedFileId,
			refundedOnly,
		);
		if (expiredFiles.length === 0) return deletedFiles;

		const objectOutcomes = await classifyExpiredObjects(expiredFiles);
		const mongooseSession = await mongoose.startSession();

		try {
			await mongooseSession.withTransaction(async () => {
				deletedFiles = await promoteOrRefundExpiredFiles(
					expiredFiles,
					objectOutcomes,
					userId,
					mongooseSession,
				);
			});
		} finally {
			await mongooseSession.endSession();
		}
	} catch (error) {
		// An aborted sweep rolls the rows back, so a stale list would drop objects still named by live rows.
		deletedFiles = [];
		console.warn(
			`Failed to release expired uploads for user ${userId}: ${error.name} ${error.code ?? ""}`.trim(),
		);
	}

	return deletedFiles;
};

// Also deletes the stored files of the rows it removes. `refundedOnly` limits it to cancelled rows, which free no quota.
export const settleExpiredPendingFiles = async (
	userId,
	excludedFileId,
	{ refundedOnly = false } = {},
) => {
	const deletedFiles = await releaseExpiredFiles(
		userId,
		excludedFileId,
		refundedOnly,
	);

	await Promise.allSettled(
		deletedFiles.map((file) => removeObject(file.objectKey, file._id)),
	);

	return deletedFiles;
};
