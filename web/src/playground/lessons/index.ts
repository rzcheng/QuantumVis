import type { Lesson } from '../types';
import bell from './bell';
import deutschJozsa from './deutschJozsa';
import ghz from './ghz';
import grover from './grover';

// teaching order: each lesson leans on the ones before it.
export const LESSONS: readonly Lesson[] = [bell, ghz, deutschJozsa, grover];
