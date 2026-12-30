import { Link } from "react-router";
import {
  Button,
  Choice,
  ConfirmButton,
  DataTable,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  remove,
  Text,
  useAction,
  useApi,
  useList,
  useSession,
} from "@moduler/sdk/admin";
import type { ReviewList } from "./answers.ts";
import { useText } from "./text.ts";

/** Reviews to publish or reject. */
export default function ReviewsPage() {
  const { t, dateTime } = useText();
  const { mayWrite } = useSession();
  const list = useList({ status: "PENDING" });
  const reviews = useApi<ReviewList>(`reviews?${list.query}`);
  const { isRunning, run } = useAction(reviews.reload);
  const decide = (id: string, decision: "PUBLISHED" | "REJECTED") => () =>
    run(
      () => post(`reviews/${id}`, { decision }),
      decision === "PUBLISHED" ? t("reviews.published") : t("reviews.rejected"),
    );
  return (
    <Page
      title={t("menu.reviews")}
      intro={t("reviews.rules")}
      actions={
        <Choice
          label={t("common.status")}
          value={list.value("status")}
          options={["PENDING", "PUBLISHED", "REJECTED"]}
          onChange={(status) => list.search({ status })}
        />
      }
    >
      <Panel>
        <Ready of={reviews}>
          {(data) => (
            <>
              <DataTable
                rows={data.reviews}
                empty={t("reviews.none")}
                columns={[
                  { label: t("reviews.rating"), cell: (row) => `${row.rating} / 5` },
                  {
                    label: t("reviews.review"),
                    cell: (row) => (
                      <div className="max-w-md whitespace-pre-line">
                        <strong>{row.title}</strong>
                        <p>{row.body}</p>
                        <Text isSubtle>
                          {row.display_name}, {row.locale}, {dateTime(row.created_at)}
                        </Text>
                      </div>
                    ),
                  },
                  {
                    label: t("reviews.photos"),
                    cell: (row) => (
                      <div className="flex gap-1">
                        {row.photos.map((url) => (
                          <a key={url} href={url} target="_blank" rel="noreferrer">
                            <img
                              src={url}
                              alt={t("reviews.photo")}
                              loading="lazy"
                              className="size-16 rounded-md object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    ),
                  },
                  {
                    label: t("common.product"),
                    cell: (row) => (
                      <Link to={`/products/${row.product_id}`} className="link">
                        {row.product_title}
                      </Link>
                    ),
                  },
                  mayWrite("reviews") && {
                    label: t("common.actions"),
                    cell: (row) => (
                      <div className="flex flex-wrap gap-2">
                        {row.status !== "PUBLISHED" && (
                          <Button
                            variant="primary"
                            disabled={isRunning || !row.publish_consent}
                            onClick={decide(row.id, "PUBLISHED")}
                          >
                            {t("reviews.publish")}
                          </Button>
                        )}
                        {row.status !== "REJECTED" && (
                          <Button disabled={isRunning} onClick={decide(row.id, "REJECTED")}>
                            {t("reviews.reject")}
                          </Button>
                        )}
                        <ConfirmButton
                          button={t("common.delete")}
                          title={t("reviews.deleteTitle")}
                          description={t("reviews.deleteText")}
                          disabled={isRunning}
                          onConfirm={() =>
                            run(() => remove(`reviews/${row.id}`), t("reviews.deleted"))
                          }
                        />
                      </div>
                    ),
                  },
                ]}
              />
              <Pager list={list} count={data.count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}
