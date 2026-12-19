"""Classroom data is separate from the learner's personal sessions."""
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, String, JSON, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.models.entities import Base, new_uuid, utc_now


def uid():
    return mapped_column(ForeignKey("users.id"), index=True)


def cid():
    return mapped_column(ForeignKey("classrooms.id"), index=True)


def timestamp():
    return mapped_column(DateTime(timezone=True),default=utc_now)


class Record:
    id: Mapped[str]=mapped_column(String(36),primary_key=True,default=new_uuid)
    created: Mapped[datetime]=timestamp()


class Teacher(Base):
    __tablename__="teacher_profiles"
    user_id: Mapped[str]=mapped_column(ForeignKey("users.id"),primary_key=True)
    state: Mapped[str]
    bio: Mapped[str]=mapped_column(Text)
    decided_by: Mapped[str|None]
    updated: Mapped[datetime]=mapped_column(DateTime(timezone=True),default=utc_now,onupdate=utc_now)


class Classroom(Record,Base):
    __tablename__="classrooms"
    owner: Mapped[str]=uid()
    title: Mapped[str]
    code: Mapped[str]=mapped_column(unique=True)
    archived: Mapped[bool]=mapped_column(default=False)
    settings: Mapped[dict]=mapped_column(JSON)


class Member(Record,Base):
    __tablename__="classroom_members"
    __table_args__=(UniqueConstraint("room","student"),)
    room: Mapped[str]=cid()
    student: Mapped[str]=uid()
    state: Mapped[str]


class Group(Record,Base):
    __tablename__="classroom_groups"
    room: Mapped[str]=cid()
    title: Mapped[str]
    students: Mapped[list]=mapped_column(JSON)


class Post(Record,Base):
    __tablename__="classroom_posts"
    room: Mapped[str]=cid()
    kind: Mapped[str]
    data: Mapped[dict]=mapped_column(JSON)


class Attachment(Base):
    __tablename__="classroom_files"
    post: Mapped[str]=mapped_column(ForeignKey("classroom_posts.id",ondelete="CASCADE"),primary_key=True)
    filename: Mapped[str]
    data: Mapped[bytes]


class Assignment(Record,Base):
    __tablename__="assignments"
    room: Mapped[str]=cid()
    title: Mapped[str]
    opens: Mapped[datetime]=mapped_column(DateTime(timezone=True))
    due: Mapped[datetime]=mapped_column(DateTime(timezone=True),index=True)
    config: Mapped[dict]=mapped_column(JSON)
    content: Mapped[dict]=mapped_column(JSON)


class Recipient(Record,Base):
    __tablename__="assignment_recipients"
    __table_args__=(UniqueConstraint("assignment","student"),)
    assignment: Mapped[str]=mapped_column(ForeignKey("assignments.id"),index=True)
    student: Mapped[str]=uid()
    extra: Mapped[int]=mapped_column(default=0)
    reminded: Mapped[bool]=mapped_column(default=False)


class Submission(Record,Base):
    __tablename__="assignment_submissions"
    __table_args__=(UniqueConstraint("recipient","number"),)
    recipient: Mapped[str]=mapped_column(ForeignKey("assignment_recipients.id"),index=True)
    number: Mapped[int]
    until: Mapped[datetime]=mapped_column(DateTime(timezone=True),index=True)
    submitted: Mapped[datetime|None]=mapped_column(DateTime(timezone=True))
    state: Mapped[str]=mapped_column(index=True,default="working")
    answers: Mapped[dict]=mapped_column(JSON,default=dict)
    result: Mapped[dict]=mapped_column(JSON,default=dict)
    grade: Mapped[dict]=mapped_column(JSON,default=dict)
    log: Mapped[list]=mapped_column(JSON,default=list)


class Notice(Record,Base):
    __tablename__="classroom_notifications"
    student: Mapped[str]=uid()
    room: Mapped[str]=cid()
    text: Mapped[str]
    seen: Mapped[bool]=mapped_column(default=False)


class Job(Record,Base):
    __tablename__="ai_grading_jobs"
    submission: Mapped[str]=mapped_column(ForeignKey("assignment_submissions.id"),unique=True)
    state: Mapped[str]=mapped_column(index=True,default="queued")
    retry_at: Mapped[datetime]=timestamp()
    tries: Mapped[int]=mapped_column(default=0)
    payer: Mapped[str]
    period: Mapped[str]
    reserved: Mapped[bool]=mapped_column(default=False)


class Quota(Base):
    __tablename__="ai_quotas"
    payer: Mapped[str]=mapped_column(primary_key=True)
    allowance: Mapped[int]
    used: Mapped[int]=mapped_column(default=0)
    period: Mapped[str]


tables=[Teacher,Classroom,Member,Group,Post,Attachment,Assignment,Recipient,Submission,Notice,Job,Quota]
