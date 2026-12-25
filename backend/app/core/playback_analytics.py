from sqlalchemy import and_, func, literal, select, union_all


def live_peak_query(session, interval, joined, conditions, client_id):
    interval_end = func.coalesce(interval.c.ended_at, interval.c.last_seen_at)
    activity_join = joined.join(interval, and_(interval.c.session_id == session.c.id, interval.c.client_id == client_id))
    activity_conditions = [*conditions, session.c.content_type == "live_stream", interval_end > interval.c.started_at]
    points = union_all(
        select(session.c.content_id.label("content_id"), interval.c.started_at.label("point"), literal(1).label("delta")).select_from(activity_join).where(*activity_conditions),
        select(session.c.content_id.label("content_id"), interval_end.label("point"), literal(-1).label("delta")).select_from(activity_join).where(*activity_conditions),
    ).subquery()
    ordering = (points.c.point, points.c.delta)
    concurrent = select(
        points.c.content_id,
        func.sum(points.c.delta).over(order_by=ordering, rows=(None, 0)).label("total"),
        func.sum(points.c.delta).over(partition_by=points.c.content_id, order_by=ordering, rows=(None, 0)).label("channel"),
    ).subquery()
    return select(concurrent.c.content_id, func.max(concurrent.c.total).label("total_peak"), func.max(concurrent.c.channel).label("channel_peak")).group_by(concurrent.c.content_id)