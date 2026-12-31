# Git Graph for Orca

오른쪽 사이드바에 커밋 그래프를 보여주는 [Orca](https://github.com/stablyai/orca) 플러그인입니다. 파일을 누르면 편집 영역의 Diff 탭에서 열리고, 우클릭으로 Git 작업을 실행합니다. [herdr-git-graph](https://github.com/HTHstudy/herdr-git-graph)를 Orca로 옮긴 것입니다.

Commit graph in Orca's right sidebar, with diffs in an editor tab and Git actions on right-click. A port of herdr-git-graph.

## 설치 / Install

```sh
orca plugin install HTHstudy/orca-git-graph
```

Orca가 권한을 보여주고 승인을 받습니다. 지우려면 `orca plugin uninstall <plugin-key>` (`orca plugin list`에 나옵니다). Orca에 원래 있는 탭은 바꾸지 않습니다. 필요한 것: Orca 1.4.300 이상, git, 이 컴퓨터에 있는 저장소(SSH 워크스페이스는 안내 문구만 나옵니다).

Orca shows the permissions and asks. Needs Orca 1.4.300+, git and a local repository.

## 사용 / Use

| | |
|---|---|
| 행 클릭, `⏎` | 커밋 정보와 파일 펼치기 / open details |
| `⌘G` | Graph 탭 열기, 보고 있으면 사이드바 닫기 (Orca 설정의 단축키에서 변경) / open the Graph tab, or close the sidebar when it shows |
| 파일 클릭 | Diff 탭에서 열기 (Unified / Split) |
| 우클릭 | 커밋, 브랜치, 원격 브랜치, 태그, 스태시, Uncommitted Changes 메뉴 |
| 라벨 더블클릭 | 브랜치 체크아웃 / check a branch out |
| `↑` `↓` `Esc` | 이동, 닫기 |
| `/`, `⏎`, `⇧⏎` | 찾기, 다음, 이전 (불러온 커밋 안에서) |
| Show All ▾ | 볼 브랜치 고르기 |

되돌리기 어려운 작업은 빨간 버튼을 직접 눌러야 하고 `⏎`로는 실행되지 않습니다. 실행 직전에 메뉴를 열었을 때와 저장소가 같은지 다시 확인하고, 달라졌으면 멈춥니다.

## Diff 탭과 파일 하나 / The one file it writes

Orca의 편집기 탭은 파일이 있어야 열립니다. 그래서 워크스페이스에 `Diff.orca-git-graph-diff` 파일 하나를 두고 다시 씁니다. 이 이름은 그 저장소의 `.git/info/exclude`에 한 번 추가되어 `git status`에 나오지 않습니다. 지워도 됩니다.

## 개발 / Development

```sh
npm test                    # tests on temporary repositories
node scripts/harness.mjs    # the panel in a browser, on a temporary repository
orca plugin validate .
orca plugin dev load .      # run this folder in Orca, with reloads
```

`src/lib` 순수 함수, `src/worker` git을 실행하는 쪽, `src/panel` 사이드바, `src/diff` Diff 탭. 의존성과 빌드가 없습니다.

MIT
