// Cindy reads plain text. Keep the Markdown formatting in the GitHub release.
export function formatReleaseNotes({ releaseNotes, description, githubRelease, version }, sha256) {
  const text = releaseNotes?.trim() || description.trim();
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const marker = /^[-*+•]\s+/u;
  // An explicit line break groups related sentences. Older notes are paragraphs.
  const items = lines.length === 1 && !marker.test(lines[0])
    ? Array.from(new Intl.Segmenter('zh', { granularity: 'sentence' }).segment(text),
      part => part.segment.trim())
    : lines;

  return [
    '### 更新内容',
    '',
    ...items.map(item => '- ' + item.replace(marker, '')),
    '',
    '### 安装与校验',
    '',
    `- [安装与使用](https://github.com/${githubRelease}/blob/v${version}/README.md)`,
    `- SHA-256 \`${sha256}\``,
    ''
  ].join('\n');
}
