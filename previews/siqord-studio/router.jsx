const router = {
  push: (href) => location.assign(href),
  replace: (href) => location.replace(href),
  refresh: () => location.reload(),
  back: () => history.back(),
};
export const useRouter = () => router;
export default function Link(props) {
  return <a {...props} />;
}
