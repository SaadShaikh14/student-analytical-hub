import { db, pool } from "./db";
import {
  users, students, attendance, exams,
  type User, type InsertUser, type InsertStudent, type Student,
  type AttendanceRecord, type InsertAttendance,
  type ExamRecord, type InsertExam,
  type ClassAnalytics
} from "@shared/schema";
import { eq, and, gte, lte, desc, sql } from "drizzle-orm";
import session from "express-session";
import connectPg from "connect-pg-simple";
import MemoryStore from "memorystore";

const PostgresSessionStore = connectPg(session);
const MemorySessionStore = MemoryStore(session);

export interface IStorage {
  // Auth
  getUser(id: number): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  // Students
  getStudents(teacherId: number): Promise<Student[]>;
  createStudent(student: InsertStudent): Promise<Student>;
  deleteStudent(id: number): Promise<void>;

  // Attendance
  getAttendance(teacherId: number, date?: string, month?: string): Promise<AttendanceRecord[]>;
  markAttendance(records: InsertAttendance[]): Promise<AttendanceRecord[]>;

  // Exams
  getExams(teacherId: number): Promise<ExamRecord[]>;
  createExam(exam: InsertExam): Promise<ExamRecord>;

  // Analytics
  getAnalytics(teacherId: number): Promise<ClassAnalytics>;

  sessionStore: session.Store;
}

export class DatabaseStorage implements IStorage {
  sessionStore: session.Store;

  constructor() {
    if (!pool) {
      throw new Error("Cannot use DatabaseStorage without a database pool");
    }
    this.sessionStore = new PostgresSessionStore({
      pool,
      createTableIfMissing: true,
    });
  }

  // Auth
  async getUser(id: number): Promise<User | undefined> {
    if (!db) return undefined;
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    if (!db) return undefined;
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    if (!db) throw new Error("DB not initialized");
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  // Students
  async getStudents(teacherId: number): Promise<Student[]> {
    if (!db) return [];
    return await db.select().from(students).where(and(eq(students.teacherId, teacherId), eq(students.active, true)));
  }

  async createStudent(student: InsertStudent): Promise<Student> {
    if (!db) throw new Error("DB not initialized");
    const [newStudent] = await db.insert(students).values(student).returning();
    return newStudent;
  }

  async deleteStudent(id: number): Promise<void> {
    if (!db) return;
    await db.update(students).set({ active: false }).where(eq(students.id, id));
  }

  // Attendance
  async getAttendance(teacherId: number, date?: string, month?: string): Promise<AttendanceRecord[]> {
    if (!db) return [];
    let query = db.select().from(attendance).where(eq(attendance.teacherId, teacherId));

    if (date) {
      query = db.select().from(attendance).where(and(eq(attendance.teacherId, teacherId), eq(attendance.date, date)));
    } else if (month) {
      const startOfMonth = `${month}-01`;
      const nextMonthDate = new Date(`${month}-01`);
      nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
      const endOfMonth = nextMonthDate.toISOString().split('T')[0];

      query = db.select().from(attendance).where(
        and(
          eq(attendance.teacherId, teacherId),
          gte(attendance.date, startOfMonth),
          sql`${attendance.date} < ${endOfMonth}`
        )
      );
    }

    return await query;
  }

  async markAttendance(records: InsertAttendance[]): Promise<AttendanceRecord[]> {
    if (!db) return [];
    const results: AttendanceRecord[] = [];
    for (const record of records) {
      const [existing] = await db.select().from(attendance).where(
        and(
          eq(attendance.studentId, record.studentId),
          eq(attendance.date, record.date)
        )
      );

      if (existing) {
        const [updated] = await db.update(attendance)
          .set({ present: record.present })
          .where(eq(attendance.id, existing.id))
          .returning();
        results.push(updated);
      } else {
        const [inserted] = await db.insert(attendance).values(record).returning();
        results.push(inserted);
      }
    }
    return results;
  }

  // Exams
  async getExams(teacherId: number): Promise<ExamRecord[]> {
    if (!db) return [];
    return await db.select().from(exams).where(eq(exams.teacherId, teacherId));
  }

  async createExam(exam: InsertExam): Promise<ExamRecord> {
    if (!db) throw new Error("DB not initialized");
    const [newExam] = await db.insert(exams).values(exam).returning();
    return newExam;
  }

  // Analytics
  async getAnalytics(teacherId: number): Promise<ClassAnalytics> {
    const studentsList = await this.getStudents(teacherId);
    const totalStudents = studentsList.length;

    if (totalStudents === 0 || !db) {
      return {
        totalStudents: 0,
        averageAttendance: 0,
        averageScore: 0,
        attendanceTrend: [],
        performanceDistribution: [],
      };
    }

    const allAttendance = await db.select().from(attendance).where(eq(attendance.teacherId, teacherId));
    const presentCount = allAttendance.filter(a => a.present).length;
    const averageAttendance = allAttendance.length > 0 ? (presentCount / allAttendance.length) * 100 : 0;

    const trendMap = new Map<string, { present: number, absent: number }>();
    allAttendance.forEach(a => {
      const d = a.date.toString();
      if (!trendMap.has(d)) trendMap.set(d, { present: 0, absent: 0 });
      if (a.present) trendMap.get(d)!.present++;
      else trendMap.get(d)!.absent++;
    });

    const attendanceTrend = Array.from(trendMap.entries())
      .map(([date, counts]) => ({ date, presentCount: counts.present, absentCount: counts.absent }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .slice(-7);

    const allExams = await this.getExams(teacherId);
    const totalScorePercentage = allExams.reduce((acc, curr) => acc + (curr.score / curr.maxScore * 100), 0);
    const averageScore = allExams.length > 0 ? totalScorePercentage / allExams.length : 0;

    const distribution = { "0-50": 0, "51-70": 0, "71-90": 0, "91-100": 0 };
    allExams.forEach(e => {
      const pct = (e.score / e.maxScore) * 100;
      if (pct <= 50) distribution["0-50"]++;
      else if (pct <= 70) distribution["51-70"]++;
      else if (pct <= 90) distribution["71-90"]++;
      else distribution["91-100"]++;
    });

    const performanceDistribution = Object.entries(distribution).map(([range, count]) => ({ range, count }));

    return {
      totalStudents,
      averageAttendance: Math.round(averageAttendance),
      averageScore: Math.round(averageScore),
      attendanceTrend,
      performanceDistribution,
    };
  }
}

export class MemStorage implements IStorage {
  private users: Map<number, User>;
  private students: Map<number, Student>;
  private attendance: Map<number, AttendanceRecord>;
  private exams: Map<number, ExamRecord>;
  sessionStore: session.Store;
  currentId: { [key: string]: number };

  constructor() {
    this.users = new Map();
    this.students = new Map();
    this.attendance = new Map();
    this.exams = new Map();
    this.currentId = { users: 1, students: 1, attendance: 1, exams: 1 };
    this.sessionStore = new MemorySessionStore({
      checkPeriod: 86400000,
    });
  }

  async getUser(id: number): Promise<User | undefined> {
    return this.users.get(id);
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    return Array.from(this.users.values()).find((user) => user.username === username);
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const id = this.currentId.users++;
    const user: User = { 
      ...insertUser, 
      id, 
      isAdmin: false, 
      createdAt: new Date() 
    };
    this.users.set(id, user);
    return user;
  }

  async getStudents(teacherId: number): Promise<Student[]> {
    return Array.from(this.students.values()).filter(
      (s) => s.teacherId === teacherId && s.active
    );
  }

  async createStudent(insertStudent: InsertStudent): Promise<Student> {
    const id = this.currentId.students++;
    const student: Student = { 
      ...insertStudent, 
      id, 
      active: true,
      rollNumber: insertStudent.rollNumber ?? null 
    };
    this.students.set(id, student);
    return student;
  }

  async deleteStudent(id: number): Promise<void> {
    const student = this.students.get(id);
    if (student) {
      this.students.set(id, { ...student, active: false });
    }
  }

  async getAttendance(teacherId: number, date?: string, month?: string): Promise<AttendanceRecord[]> {
    let records = Array.from(this.attendance.values()).filter(a => a.teacherId === teacherId);
    if (date) {
      records = records.filter(a => a.date === date);
    } else if (month) {
      records = records.filter(a => a.date.startsWith(month));
    }
    return records;
  }

  async markAttendance(records: InsertAttendance[]): Promise<AttendanceRecord[]> {
    const results: AttendanceRecord[] = [];
    for (const record of records) {
      const existing = Array.from(this.attendance.values()).find(
        a => a.studentId === record.studentId && a.date === record.date
      );

      if (existing) {
        const updated = { ...existing, present: record.present };
        this.attendance.set(existing.id, updated);
        results.push(updated);
      } else {
        const id = this.currentId.attendance++;
        const inserted = { ...record, id };
        this.attendance.set(id, inserted);
        results.push(inserted);
      }
    }
    return results;
  }

  async getExams(teacherId: number): Promise<ExamRecord[]> {
    return Array.from(this.exams.values()).filter(e => e.teacherId === teacherId);
  }

  async createExam(insertExam: InsertExam): Promise<ExamRecord> {
    const id = this.currentId.exams++;
    const exam = { ...insertExam, id };
    this.exams.set(id, exam);
    return exam;
  }

  async getAnalytics(teacherId: number): Promise<ClassAnalytics> {
    const studentsList = await this.getStudents(teacherId);
    const totalStudents = studentsList.length;

    if (totalStudents === 0) {
      return {
        totalStudents: 0,
        averageAttendance: 0,
        averageScore: 0,
        attendanceTrend: [],
        performanceDistribution: [],
      };
    }

    const allAttendance = Array.from(this.attendance.values()).filter(a => a.teacherId === teacherId);
    const presentCount = allAttendance.filter(a => a.present).length;
    const averageAttendance = allAttendance.length > 0 ? (presentCount / allAttendance.length) * 100 : 0;

    const trendMap = new Map<string, { present: number, absent: number }>();
    allAttendance.forEach(a => {
      const d = a.date;
      if (!trendMap.has(d)) trendMap.set(d, { present: 0, absent: 0 });
      if (a.present) trendMap.get(d)!.present++;
      else trendMap.get(d)!.absent++;
    });

    const attendanceTrend = Array.from(trendMap.entries())
      .map(([date, counts]) => ({ date, presentCount: counts.present, absentCount: counts.absent }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .slice(-7);

    const allExams = await this.getExams(teacherId);
    const totalScorePercentage = allExams.reduce((acc, curr) => acc + (curr.score / curr.maxScore * 100), 0);
    const averageScore = allExams.length > 0 ? totalScorePercentage / allExams.length : 0;

    const distribution = { "0-50": 0, "51-70": 0, "71-90": 0, "91-100": 0 };
    allExams.forEach(e => {
      const pct = (e.score / e.maxScore) * 100;
      if (pct <= 50) distribution["0-50"]++;
      else if (pct <= 70) distribution["51-70"]++;
      else if (pct <= 90) distribution["71-90"]++;
      else distribution["91-100"]++;
    });

    const performanceDistribution = Object.entries(distribution).map(([range, count]) => ({ range, count }));

    return {
      totalStudents,
      averageAttendance: Math.round(averageAttendance),
      averageScore: Math.round(averageScore),
      attendanceTrend,
      performanceDistribution,
    };
  }
}

export const storage = process.env.DATABASE_URL ? new DatabaseStorage() : new MemStorage();
