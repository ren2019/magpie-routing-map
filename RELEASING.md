# npm releases

The public repository is `ren2019/magpie-routing-map`. Only a new
`npm-v<version>` tag on a commit reachable from its `main` branch can
publish. The version must match `package.json` exactly. A plain `v*`
tag has no effect on npm.

1. Update the version, run `npm test`, and sync the reviewed release files
   to the public repository's `main` branch. Include the workflow and script.
2. In the public checkout, run `gh workflow run publish.yml --ref main`.
   Check that the package job passes. Manual runs only test and pack.
3. From the clean, up-to-date public checkout, push the release tag.

   ```sh
   version=$(node -p 'require("./package.json").version')
   git tag "npm-v$version" HEAD
   git push origin "refs/tags/npm-v$version"
   ```

4. Check the [workflow run](https://github.com/ren2019/magpie-routing-map/actions/workflows/publish.yml)
   and `npm view magpie-routing-map dist-tags`. Stable versions use
   `latest`. Prereleases use `next`. The initial manual publication of
   `0.2.0-preview.4` used `latest`.

The npm trusted publisher binds this repository, `publish.yml` and the
`npm-publish` environment. That environment accepts only `npm-v*` tags.
The publish job verifies the archive digest, uses OIDC with provenance,
and checks the public dist-tag and integrity after publication.

If verification times out, check `npm view "magpie-routing-map@$version" dist.integrity`
against the build output before retrying. A published version cannot be
overwritten. Keep existing tags in place.
