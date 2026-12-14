import { db } from './db/client';
import * as s from './db/schema';
import { users } from './db/schema';
export async function addPost(authorId: number) { return db.insert(s.posts).values({ authorId }); }
export async function postsWithAuthors() { return db.select().from(s.posts).innerJoin(users, undefined as any); }
export async function allUsers() { return db.query.users.findMany(); }
export async function renameUser(id: number) { return db.update(users).set({ name: 'x' }); }
