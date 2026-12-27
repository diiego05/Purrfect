import { Response } from 'express';
import { AuthRequest } from '../middlewares/auth';
import * as lectureNoteService from '../services/lectureNoteService';
import { ServiceError } from '../utils/ServiceError';
export const getLectureNotes = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    res
      .status(200)
      .json(
        await lectureNoteService.getLectureNotes(
          req.user,
          String(req.params.courseId),
          String(req.params.lectureId),
        ),
      );
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    throw error;
  }
};
export const createLectureNote = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    res
      .status(201)
      .json(
        await lectureNoteService.createLectureNote(
          req.user,
          String(req.params.courseId),
          String(req.params.lectureId),
          req.body,
        ),
      );
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    throw error;
  }
};
export const updateLectureNote = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    res
      .status(200)
      .json(
        await lectureNoteService.updateLectureNote(
          req.user,
          String(req.params.noteId),
          req.body,
        ),
      );
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    throw error;
  }
};
export const deleteLectureNote = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    res
      .status(200)
      .json(
        await lectureNoteService.deleteLectureNote(
          req.user,
          String(req.params.noteId),
        ),
      );
  } catch (error) {
    if (error instanceof ServiceError) {
      res.status(error.status).json(error.details);
      return;
    }
    throw error;
  }
};
