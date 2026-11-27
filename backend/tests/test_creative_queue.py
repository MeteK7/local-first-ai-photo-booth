import asyncio
from collections import deque
from threading import Event
from uuid import uuid4

from app import creative


def test_worker_wakes_from_idle_and_drains_jobs_without_a_pause(monkeypatch):
    idle, finished = Event(), Event()
    jobs, completed = deque(), []

    def render_next(*_):
        if not jobs:
            idle.set()
            return False
        completed.append(jobs.popleft())
        if len(completed) == 2:
            finished.set()
        return True

    monkeypatch.setattr(creative, 'run_render', render_next)

    async def check():
        queue = creative.RenderQueue()
        async with creative.creative_worker(None, None, queue):
            assert await asyncio.to_thread(idle.wait, 1)
            jobs.extend(['first', 'second'])
            queue.wake()
            assert await asyncio.to_thread(finished.wait, .6)
            assert completed == ['first', 'second']

    asyncio.run(check())


def test_latest_explicit_selection_takes_priority_and_duplicate_hints_are_deduplicated():
    queue = creative.RenderQueue()
    first, second = uuid4(), uuid4()
    queue.wake(first)
    queue.wake(second)
    queue.wake(first)
    assert queue.take_priority() == first
    assert queue.take_priority() == second
    assert queue.take_priority() is None
