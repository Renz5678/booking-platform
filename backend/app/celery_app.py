from celery import Celery

from app.config import settings

REDIS_URL = settings.REDIS_URL

celery_app = Celery(
    "alaga_worker",
    broker=REDIS_URL,
    include=["app.tasks.reminders"],
)

celery_app.conf.update(
    task_ignore_result=True,
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="Asia/Manila",
    enable_utc=True,
    broker_connection_retry_on_startup=True,
    broker_connection_max_retries=2,
    broker_transport_options={
        "socket_connect_timeout": 5,
        "socket_timeout": 10,
        "retry_on_timeout": True,
        "health_check_interval": 30,
    },
    beat_schedule={
        "expire-stale-bookings-every-5-minutes": {
            "task": "app.tasks.reminders.expire_stale_bookings_task",
            "schedule": 300.0,  # 5 minutes in seconds
        },
        "send-due-session-reminders-every-5-minutes": {
            "task": "app.tasks.reminders.send_due_session_reminders_task",
            "schedule": 300.0,  # 5 minutes in seconds
        },
    },
)
