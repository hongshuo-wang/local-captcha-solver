const size = 325_054;
const blob = 'fbd9f9a95f6013d8ecaef81e02b0033e5882a675';
const path = 'ThirdPartyNotices.txt';
const repo = 'microsoft/onnxruntime';
const gitUrl = `https://api.github.com/repos/${repo}/git/blobs/${blob}`;

function jsonResponse(value) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => JSON.stringify(value),
  };
}

globalThis.fetch = async (input) => {
  const url = String(input);

  if (url.startsWith(`https://api.github.com/repos/${repo}/contents/`)) {
    return jsonResponse({ path, sha: blob, size, git_url: gitUrl });
  }

  if (url === gitUrl) {
    return jsonResponse({
      encoding: 'base64',
      sha: blob,
      size,
      content: Buffer.alloc(size).toString('base64'),
    });
  }

  throw new Error(`Unexpected fixture URL: ${url}`);
};
