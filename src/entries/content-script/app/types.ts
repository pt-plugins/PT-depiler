import type { IParsedTorrentListSection, ITorrent } from "@ptd/site";

export interface IRemoteDownloadDialogData {
  show: boolean;
  torrents: ITorrent[];
  isDefaultSend: boolean;
}

export interface IAdvanceListDialogData {
  show: boolean;
  torrents: ITorrent[];
  sections: IParsedTorrentListSection[];
}

export interface IFavoriteDialogData {
  show: boolean;
  torrents: ITorrent[];
}
