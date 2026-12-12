import queue

from flask import Blueprint, Response, stream_with_context

from ..dashboard_events import HEARTBEAT_SECONDS, get_event_bus

api = Blueprint("kestro_events", __name__, url_prefix="/api/kestro")


def _format_event(topic: str) -> str:
    return f"event: {topic}\ndata: {{\"topic\": \"{topic}\"}}\n\n"


@api.route("/events")
def dashboard_events() -> Response:
    bus = get_event_bus()
    subscriber = bus.subscribe()

    def stream():
        try:
            yield _format_event("hello")
            while True:
                try:
                    topic = subscriber.get(timeout=HEARTBEAT_SECONDS)
                except queue.Empty:
                    yield ": heartbeat\n\n"
                    continue
                yield _format_event(topic)
        finally:
            bus.unsubscribe(subscriber)

    return Response(
        stream_with_context(stream()),
        status=200,
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
