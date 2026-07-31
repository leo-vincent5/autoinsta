import { useMemo, useState } from "react";
import type { Post } from "./App";
import "./calendar.css";

type Props = {
  posts: Post[];
  onEdit: (post: Post) => void;
};

const weekdays = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function dayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export default function CalendarView({ posts, onEdit }: Props) {
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const next = posts
      .filter(post => post.status === "scheduled" && post.scheduled_at)
      .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))[0];
    const date = next ? new Date(next.scheduled_at!) : new Date();
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });

  const scheduledPosts = useMemo(
    () => posts
      .filter(post => post.status === "scheduled" && post.scheduled_at)
      .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!)),
    [posts]
  );

  const postsByDay = useMemo(() => {
    const result = new Map<string, Post[]>();
    for (const post of scheduledPosts) {
      const key = dayKey(new Date(post.scheduled_at!));
      result.set(key, [...(result.get(key) || []), post]);
    }
    return result;
  }, [scheduledPosts]);

  const calendarDays = useMemo(() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
    const start = new Date(year, month, 1 - firstWeekday);
    return Array.from({ length: 42 }, (_, index) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)
    );
  }, [visibleMonth]);

  const upcoming = scheduledPosts.filter(post => new Date(post.scheduled_at!) >= new Date()).slice(0, 6);
  const nextPost = upcoming[0];

  function changeMonth(offset: number) {
    setVisibleMonth(current => new Date(current.getFullYear(), current.getMonth() + offset, 1));
  }

  return (
    <section className="calendar-view">
      <div className="calendar-hero">
        <div>
          <p className="eyebrow">PLANNING ÉDITORIAL</p>
          <h2>Calendrier des publications</h2>
          <span>{scheduledPosts.length} publication{scheduledPosts.length > 1 ? "s" : ""} programmée{scheduledPosts.length > 1 ? "s" : ""}</span>
        </div>
        {nextPost ? <button className="next-post-card" onClick={() => onEdit(nextPost)}>
          <img src={nextPost.image_url} />
          <span><small>PROCHAINE PHOTO</small><b>{new Date(nextPost.scheduled_at!).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b></span>
        </button> : <div className="no-next-post">Aucune publication à venir</div>}
      </div>

      <div className="calendar-layout">
        <div className="calendar-panel">
          <div className="calendar-toolbar">
            <button onClick={() => changeMonth(-1)} aria-label="Mois précédent">‹</button>
            <h3>{visibleMonth.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</h3>
            <div>
              <button className="today" onClick={() => setVisibleMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Aujourd’hui</button>
              <button onClick={() => changeMonth(1)} aria-label="Mois suivant">›</button>
            </div>
          </div>
          <div className="calendar-grid weekdays">
            {weekdays.map(day => <span key={day}>{day}</span>)}
          </div>
          <div className="calendar-grid days">
            {calendarDays.map(date => {
              const dayPosts = postsByDay.get(dayKey(date)) || [];
              const outside = date.getMonth() !== visibleMonth.getMonth();
              const today = dayKey(date) === dayKey(new Date());
              return <div className={`calendar-day ${outside ? "outside" : ""} ${today ? "today" : ""}`} key={date.toISOString()}>
                <time>{date.getDate()}</time>
                <div className="day-posts">
                  {dayPosts.slice(0, 2).map(post =>
                    <button key={post.id} onClick={() => onEdit(post)} title={post.caption || "Publication programmée"}>
                      <img src={post.image_url} />
                      <span>{new Date(post.scheduled_at!).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                    </button>
                  )}
                  {dayPosts.length > 2 && <small>+{dayPosts.length - 2}</small>}
                </div>
              </div>;
            })}
          </div>
        </div>

        <section className="upcoming-panel">
          <p className="eyebrow">À VENIR</p>
          <h3>Prochaines photos</h3>
          {!upcoming.length && <p className="calendar-empty">Choisis une date dans une publication pour la voir apparaître ici.</p>}
          {upcoming.map((post, index) =>
            <button className={index === 0 ? "first" : ""} key={post.id} onClick={() => onEdit(post)}>
              <img src={post.image_url} />
              <span>
                <b>{new Date(post.scheduled_at!).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "short" })}</b>
                <small>{new Date(post.scheduled_at!).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · {post.caption || "Sans description"}</small>
              </span>
            </button>
          )}
        </section>
      </div>
    </section>
  );
}
