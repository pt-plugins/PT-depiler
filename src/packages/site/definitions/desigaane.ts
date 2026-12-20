/**
 * @JackettDefinitions https://github.com/Jackett/Jackett/blob/master/src/Jackett.Common/Indexers/Definitions/DesiGaane.cs
 */
import { type ISiteMetadata } from "../types";
import { SchemaMetadata } from "../schemas/GazelleJSONAPI.ts";

export const siteMetadata: ISiteMetadata = {
  ...SchemaMetadata,

  version: 1,
  lang: "en-US",

  id: "desigaane",
  name: "DesiGaane",
  aka: ["DG"],
  description: "DesiGaane is a private tracker focused on Indian music",
  tags: ["音楽", "印度音乐"],
  timezoneOffset: "+0000",
  collaborator: [], // 若你知道协作者 ID，请填入

  type: "private",
  schema: "GazelleJSONAPI",

  urls: ["https://desigaane.rocks/"],

  search: {
    ...SchemaMetadata.search,
    advanceKeywordParams: {
      imdb: false,
    },
  },

  levelRequirements: [
    { id: 1, name: "User", privilege: "None" },
    {
      id: 2,
      name: "Member",
      interval: "P1W",
      uploaded: "10GiB",
      ratio: 0.7,
      privilege: "Invites",
    },
    {
      id: 3,
      name: "Power User",
      interval: "P2W",
      uploads: 5,
      uploaded: "25GB",
      ratio: 1.05,
      privilege: "",
    },
    {
      id: 4,
      name: "Elite",
      interval: "P4W",
      uploads: 50,
      uploaded: "100GB",
      ratio: 1.05,
      privilege: "",
    },
    {
      id: 5,
      name: "Torrent Master",
      interval: "P8W",
      uploads: 500,
      uploaded: "500GB",
      ratio: 1.05,
      privilege: "",
    },
    {
      id: 6,
      name: "Power Torrent Master",
      interval: "P8W",
      uploads: 500,
      uploaded: "500GB",
      ratio: 1.05,
      privilege: "",
    },
    {
      id: 7,
      name: "Elite Torrent Master",
      interval: "P8W",
      uploads: 500,
      uploaded: "500GB",
      ratio: 1.05,
      privilege: "",
    },
    {
      id: 8,
      name: "Ultimate Torrent Master",
      interval: "P8W",
      uploads: 2000,
      uploaded: "2TB",
      ratio: 1.05,
      privilege: "Can view search past page 20.",
    },
  ],
};
